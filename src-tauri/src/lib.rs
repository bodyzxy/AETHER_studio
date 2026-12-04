mod color_pipeline;

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::process::Command;
use std::sync::Arc;
use tokio::sync::RwLock;

use color_pipeline::{GpuAdapterSummary, GradeParamsDto, WgpuColorPipeline};

pub struct AppState {
    pub pipeline: Option<Arc<WgpuColorPipeline>>,
    pub current_grade: RwLock<GradeParamsDto>,
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.len() % 4 != 0 {
        return Err("Invalid base64 length".to_string());
    }
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    for chunk in clean.chunks_exact(4) {
        let a = val(chunk[0]).ok_or("Invalid base64 char")?;
        let b = val(chunk[1]).ok_or("Invalid base64 char")?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or("Invalid base64 char")?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or("Invalid base64 char")?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
async fn get_gpu_info(state: tauri::State<'_, AppState>) -> Result<Option<GpuAdapterSummary>, String> {
    Ok(state.pipeline.as_ref().map(|p| p.adapter_info.clone()))
}

#[tauri::command]
async fn sync_grade_params(
    params: GradeParamsDto,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let mut guard = state.current_grade.write().await;
    *guard = params;
    Ok(())
}

#[tauri::command]
async fn get_grade_params(state: tauri::State<'_, AppState>) -> Result<GradeParamsDto, String> {
    let guard = state.current_grade.read().await;
    Ok(guard.clone())
}

#[tauri::command]
async fn render_frame_gpu(
    rgba: Vec<u8>,
    width: u32,
    height: u32,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<u8>, String> {
    let pipeline = state
        .pipeline
        .as_ref()
        .ok_or_else(|| "GPU Compute Pipeline unavailable".to_string())?;
    let params = state.current_grade.read().await.clone();
    pipeline
        .process_frame(&rgba, width, height, &params)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_export_save_path(
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<String>, String> {
    let ext_refs: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();
    let handle = rfd::AsyncFileDialog::new()
        .set_file_name(&default_name)
        .add_filter(&filter_name, &ext_refs)
        .save_file()
        .await;
    Ok(handle.map(|h| h.path().to_string_lossy().to_string()))
}

#[tauri::command]
async fn write_export_chunk(
    path: String,
    base64_chunk: String,
    append: bool,
) -> Result<(), String> {
    let bytes = decode_base64(&base64_chunk)?;
    let mut file = if append {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| e.to_string())?
    } else {
        File::create(&path).map_err(|e| e.to_string())?
    };
    file.write_all(&bytes).map_err(|e| e.to_string())?;
    Ok(())
}

fn resolve_ffmpeg_bin() -> &'static str {
    for candidate in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"] {
        if std::path::Path::new(candidate).exists() {
            return candidate;
        }
    }
    "ffmpeg"
}

#[tauri::command]
async fn check_ffmpeg_available() -> bool {
    Command::new(resolve_ffmpeg_bin())
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[tauri::command]
async fn transcode_video_file(
    temp_input: String,
    output_path: String,
    format_id: String,
    bitrate_mbps: u32,
) -> Result<(), String> {
    let bitrate_arg = format!("{}M", bitrate_mbps.max(4));
    let mut cmd = Command::new(resolve_ffmpeg_bin());
    cmd.arg("-y").arg("-i").arg(&temp_input);

    match format_id.as_str() {
        "mp4_h264" => {
            cmd.args(["-c:v", "libx264", "-preset", "slow", "-crf", "16", "-b:v", &bitrate_arg, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "320k"]);
        }
        "mp4_hevc" | "mkv_hevc" => {
            cmd.args(["-c:v", "libx265", "-preset", "medium", "-crf", "18", "-b:v", &bitrate_arg, "-pix_fmt", "yuv420p10le", "-c:a", "aac", "-b:a", "320k"]);
        }
        "mov_prores" => {
            cmd.args(["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le", "-c:a", "pcm_s16le"]);
        }
        "webm_vp9" => {
            cmd.args(["-c:v", "libvpx-vp9", "-b:v", &bitrate_arg, "-crf", "18", "-c:a", "libopus"]);
        }
        "avi_h264" => {
            cmd.args(["-c:v", "libx264", "-crf", "17", "-c:a", "mp3"]);
        }
        "gif" => {
            cmd.args(["-vf", "fps=15,scale=960:-1:flags=lanczos"]);
        }
        _ => {
            cmd.args(["-c:v", "copy", "-c:a", "copy"]);
        }
    }

    cmd.arg(&output_path);
    let out = cmd.output().map_err(|e| format!("Failed to launch ffmpeg: {}", e))?;
    let _ = std::fs::remove_file(&temp_input);
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("FFmpeg transcode failed: {}", stderr));
    }
    Ok(())
}

#[tauri::command]
async fn get_temp_export_path(filename: String) -> String {
    std::env::temp_dir()
        .join(filename)
        .to_string_lossy()
        .to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let pipeline = pollster::block_on(WgpuColorPipeline::new()).ok().map(Arc::new);
    let app_state = AppState {
        pipeline,
        current_grade: RwLock::new(GradeParamsDto::default()),
    };

    tauri::Builder::default()
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            get_gpu_info,
            sync_grade_params,
            get_grade_params,
            render_frame_gpu,
            pick_export_save_path,
            write_export_chunk,
            check_ffmpeg_available,
            transcode_video_file,
            get_temp_export_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running AETHER Studio");
}
