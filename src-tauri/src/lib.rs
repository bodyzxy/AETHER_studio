mod color_pipeline;

use std::sync::Arc;
use tokio::sync::RwLock;

use color_pipeline::{GpuAdapterSummary, GradeParamsDto, WgpuColorPipeline};

pub struct AppState {
    pub pipeline: Option<Arc<WgpuColorPipeline>>,
    pub current_grade: RwLock<GradeParamsDto>,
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
            render_frame_gpu
        ])
        .run(tauri::generate_context!())
        .expect("error while running AETHER Studio");
}
