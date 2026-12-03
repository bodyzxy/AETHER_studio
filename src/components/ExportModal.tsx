import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Film, Image as ImageIcon, FileCode2, CheckCircle2, AlertCircle } from 'lucide-react';
import { GlassButton } from './GlassButton';
import { checkFfmpegAvailable } from '../engine/tauriBridge';

export type ExportMode = 'video' | 'image' | 'lut';

export interface VideoExportOptions {
  formatId: string;
  extension: string;
  filterName: string;
  mimeType: string;
  needsFfmpeg: boolean;
  bitrateMbps: number;
  fps: number;
}

export interface ImageExportOptions {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  extension: string;
  quality: number;
}

interface ExportModalProps {
  open: boolean;
  hasVideo: boolean;
  hasMedia: boolean;
  progress: number | null;
  statusMsg: string | null;
  errorMsg: string | null;
  onClose: () => void;
  onExportVideo: (opts: VideoExportOptions) => void;
  onExportImage: (opts: ImageExportOptions) => void;
  onExportLut: (size: 17 | 33) => void;
}

const VIDEO_FORMATS = [
  { id: 'mp4_native', label: 'MP4 (H.264 原生高画质)', ext: 'mp4', filter: 'MP4 Video', mime: 'video/mp4', ffmpegOptional: true },
  { id: 'webm_vp9', label: 'WebM (VP9 高画质)', ext: 'webm', filter: 'WebM Video', mime: 'video/webm;codecs=vp9', ffmpegOptional: false },
  { id: 'webm_vp8', label: 'WebM (VP8 通用)', ext: 'webm', filter: 'WebM Video', mime: 'video/webm;codecs=vp8', ffmpegOptional: false },
  { id: 'mov_prores', label: 'MOV (ProRes 422 HQ 母带)', ext: 'mov', filter: 'QuickTime MOV', mime: 'video/webm', needsFfmpeg: true },
  { id: 'mkv_hevc', label: 'MKV (H.265 / HEVC 10-bit)', ext: 'mkv', filter: 'Matroska Video', mime: 'video/webm', needsFfmpeg: true },
  { id: 'avi_h264', label: 'AVI (H.264 封装)', ext: 'avi', filter: 'AVI Video', mime: 'video/webm', needsFfmpeg: true },
  { id: 'gif', label: 'GIF 高清动图', ext: 'gif', filter: 'GIF Image', mime: 'video/webm', needsFfmpeg: true },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  hasVideo,
  hasMedia,
  progress,
  statusMsg,
  errorMsg,
  onClose,
  onExportVideo,
  onExportImage,
  onExportLut,
}) => {
  const [mode, setMode] = useState<ExportMode>(hasVideo ? 'video' : 'image');
  const [ffmpegReady, setFfmpegReady] = useState<boolean>(false);

  const [selectedFormatId, setSelectedFormatId] = useState<string>('mp4_native');
  const [bitrateMbps, setBitrateMbps] = useState<number>(35);
  const [fps, setFps] = useState<number>(30);

  const [imgFormat, setImgFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [lutSize, setLutSize] = useState<17 | 33>(33);

  useEffect(() => {
    if (open) {
      setMode(hasVideo ? 'video' : 'image');
      void checkFfmpegAvailable().then(setFfmpegReady);
    }
  }, [hasVideo, open]);

  const isExporting = progress !== null && progress < 100;
  const chosenFmt = VIDEO_FORMATS.find((f) => f.id === selectedFormatId) ?? VIDEO_FORMATS[0];
  const nativeMp4Supported =
    typeof MediaRecorder !== 'undefined' &&
    (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1') || MediaRecorder.isTypeSupported('video/mp4'));
  const requiresFfmpegButMissing =
    Boolean(chosenFmt.needsFfmpeg || (chosenFmt.id === 'mp4_native' && !nativeMp4Supported)) && !ffmpegReady;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !isExporting && onClose()}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(226, 232, 240, 0.45)',
            backdropFilter: 'blur(12px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{
              width: 540,
              maxWidth: '94vw',
              padding: '18px 22px',
              background: 'rgba(250, 252, 255, 0.92)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>导出工作台</span>
              <GlassButton disabled={isExporting} onClick={onClose} style={{ padding: '4px 8px' }}>
                <X size={14} />
              </GlassButton>
            </div>

            {/* Mode Switcher */}
            <div style={{ display: 'flex', gap: 8 }}>
              <GlassButton active={mode === 'video'} onClick={() => setMode('video')} disabled={!hasVideo || isExporting}>
                <Film size={13.5} />
                <span>导出视频</span>
              </GlassButton>
              <GlassButton active={mode === 'image'} onClick={() => setMode('image')} disabled={!hasMedia || isExporting}>
                <ImageIcon size={13.5} />
                <span>导出静帧图片</span>
              </GlassButton>
              <GlassButton active={mode === 'lut'} onClick={() => setMode('lut')} disabled={isExporting}>
                <FileCode2 size={13.5} />
                <span>导出 .cube LUT</span>
              </GlassButton>
            </div>

            {mode === 'video' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    封装与编码格式 {ffmpegReady ? '（已检测到 FFmpeg，支持全格式高画质转码）' : '（内置原生编码，安装 FFmpeg 可解锁 ProRes / HEVC / MKV / GIF）'}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {VIDEO_FORMATS.map((fmt) => {
                      const active = selectedFormatId === fmt.id;
                      const locked = Boolean(fmt.needsFfmpeg && !ffmpegReady);
                      return (
                        <button
                          key={fmt.id}
                          onClick={() => setSelectedFormatId(fmt.id)}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 10,
                            border: active ? '1.5px solid #df1b2f' : '1px solid rgba(148,163,184,0.32)',
                            background: active ? 'rgba(223,27,47,0.08)' : 'rgba(255,255,255,0.75)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            opacity: locked ? 0.58 : 1,
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: active ? '#df1b2f' : '#14181f',
                          }}
                        >
                          {fmt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>画质码率</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {[
                        { label: '母带 50M', val: 50 },
                        { label: '高画质 35M', val: 35 },
                        { label: '标准 15M', val: 15 },
                      ].map((q) => (
                        <GlassButton key={q.val} active={bitrateMbps === q.val} onClick={() => setBitrateMbps(q.val)} style={{ padding: '5px 8px', fontSize: 11 }}>
                          {q.label}
                        </GlassButton>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>帧率 FPS</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {[24, 30, 60].map((val) => (
                        <GlassButton key={val} active={fps === val} onClick={() => setFps(val)} style={{ padding: '5px 10px', fontSize: 11 }}>
                          {val} fps
                        </GlassButton>
                      ))}
                    </div>
                  </div>
                </div>

                {requiresFfmpegButMissing && (
                  <div style={{ fontSize: 11, color: '#b45309', background: 'rgba(245, 158, 11, 0.12)', padding: '7px 10px', borderRadius: 8 }}>
                    当前系统未检测到 FFmpeg，该封装需要 FFmpeg 才能转码。你可以先选择 <strong>WebM (VP9 高画质)</strong> 直接原生导出，或安装 FFmpeg 后自动解锁全部格式。
                  </div>
                )}

                <GlassButton
                  active
                  disabled={isExporting || !hasVideo || requiresFfmpegButMissing}
                  onClick={() =>
                    onExportVideo({
                      formatId: chosenFmt.id,
                      extension: chosenFmt.ext,
                      filterName: chosenFmt.filter,
                      mimeType:
                        chosenFmt.id === 'mp4_native' && nativeMp4Supported
                          ? MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')
                            ? 'video/mp4;codecs=avc1'
                            : 'video/mp4'
                          : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
                            ? 'video/webm;codecs=vp9'
                            : 'video/webm',
                      needsFfmpeg: Boolean(chosenFmt.needsFfmpeg || (chosenFmt.id === 'mp4_native' && !nativeMp4Supported)),
                      bitrateMbps,
                      fps,
                    })
                  }
                  style={{ width: '100%', padding: '10px 16px' }}
                >
                  {isExporting ? `正在 GPU 逐帧渲染导出 (${Math.round(progress ?? 0)}%)...` : '开始高画质渲染并保存'}
                </GlassButton>
              </div>
            )}

            {mode === 'image' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>选择静帧图片格式</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {[
                    { mime: 'image/png' as const, ext: 'png', label: 'PNG (无损原画)' },
                    { mime: 'image/jpeg' as const, ext: 'jpg', label: 'JPG (98% 高画质)' },
                    { mime: 'image/webp' as const, ext: 'webp', label: 'WebP (高压缩高画质)' },
                  ].map((item) => (
                    <GlassButton key={item.ext} active={imgFormat === item.mime} onClick={() => setImgFormat(item.mime)}>
                      {item.label}
                    </GlassButton>
                  ))}
                </div>
                <GlassButton
                  active
                  disabled={!hasMedia}
                  onClick={() =>
                    onExportImage({
                      mimeType: imgFormat,
                      extension: imgFormat === 'image/png' ? 'png' : imgFormat === 'image/jpeg' ? 'jpg' : 'webp',
                      quality: 0.98,
                    })
                  }
                  style={{ width: '100%', padding: '10px 16px' }}
                >
                  保存当前调色帧
                </GlassButton>
              </div>
            )}

            {mode === 'lut' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>3D LUT 网格精度</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <GlassButton active={lutSize === 17} onClick={() => setLutSize(17)}>17 × 17 × 17 (轻量)</GlassButton>
                  <GlassButton active={lutSize === 33} onClick={() => setLutSize(33)}>33 × 33 × 33 (电影标准)</GlassButton>
                </div>
                <GlassButton active onClick={() => onExportLut(lutSize)} style={{ width: '100%', padding: '10px 16px' }}>
                  导出标准 .cube 文件
                </GlassButton>
              </div>
            )}

            {progress !== null && (
              <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'rgba(148,163,184,0.25)', overflow: 'hidden' }}>
                <div style={{ width: `${Math.min(100, progress)}%`, height: '100%', background: '#df1b2f', transition: 'width 150ms linear' }} />
              </div>
            )}

            {statusMsg && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#047857', background: 'rgba(16,185,129,0.1)', padding: '8px 10px', borderRadius: 8 }}>
                <CheckCircle2 size={14} />
                <span style={{ wordBreak: 'break-all' }}>{statusMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#be123c', background: 'rgba(225,29,72,0.1)', padding: '8px 10px', borderRadius: 8 }}>
                <AlertCircle size={14} />
                <span>{errorMsg}</span>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
