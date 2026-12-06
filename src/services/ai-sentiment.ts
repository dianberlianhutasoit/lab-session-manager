
import type { LeaveCategory, SentimentLabel } from '@/types';

export type { SentimentLabel };

export interface AISentimentResult {
  label: SentimentLabel;
  status: string;
  summary: string;
  scores?: number[] | null;
}

export interface AIPermissionAnalysisResult extends AISentimentResult {
  category: LeaveCategory;
  categoryLabel: string;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createSentimentClassifier } = require('../../ai/sentiment');
const sentimentModel = require('../../ai/model-edom.json');

const classifier = createSentimentClassifier(sentimentModel);

// Deteksi kategori izin
export function detectLeaveCategory(text: string): LeaveCategory {
  if (!text || typeof text !== 'string') return 'LAINNYA';
  const lower = text.toLowerCase();

  if (
    /sakit|demam|flu|batuk|pusing|rawat|opname|dokter|medis|klinik|rumah sakit|rs\b|tidak enak badan|lemas|cedera|kecelakaan|tifus|maag|diare|panas|muntah/i.test(
      lower
    )
  ) {
    return 'SAKIT';
  }

  if (
    /dispensasi|lomba|kompetisi|delegasi|mewakili|turnamen|dinas|organisasi|kepanitiaan|kepengurusan|konferensi|seminar nasional/i.test(
      lower
    )
  ) {
    return 'DISPENSASI';
  }

  if (
    /kuliah|ujian|uts|uas|kuis|responsi|sidang|sempro|skripsi|kelas pengganti|bimbingan|akademik/i.test(
      lower
    )
  ) {
    return 'IZIN_AKADEMIK';
  }

  return 'LAINNYA';
}

// Nama tampilan kategori
export function getCategoryDisplayName(category: LeaveCategory): string {
  switch (category) {
    case 'SAKIT':
      return 'Sakit';
    case 'IZIN_AKADEMIK':
      return 'Izin Akademik';
    case 'DISPENSASI':
      return 'Dispensasi';
    default:
      return 'Keperluan Lain';
  }
}

// Analisis alasan izin
export function analyzePermissionReason(text: string): AIPermissionAnalysisResult {
  const sentimentResult = analyzeSentiment(text);
  const category = detectLeaveCategory(text);
  const categoryLabel = getCategoryDisplayName(category);

  const sentimentPart = sentimentResult.label
    ? `Sentimen: ${sentimentResult.label}`
    : 'Sentimen: netral';

  const summary = `Kategori terdeteksi: ${categoryLabel} (${sentimentPart})`;

  return {
    ...sentimentResult,
    category,
    categoryLabel,
    summary,
  };
}

// Analisis sentimen teks
export function analyzeSentiment(text: string): AISentimentResult {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return {
      label: null,
      status: 'empty_input',
      summary: 'Komentar/alasan belum dapat dianalisis (teks kosong).',
      scores: null,
    };
  }

  try {
    const result = classifier(text);

    if (!result.label) {
      return {
        label: null,
        status: result.status ?? 'unknown_vocabulary',
        summary: 'Komentar/alasan belum dapat dianalisis. Coba gunakan kalimat yang lebih jelas.',
        scores: result.scores ?? null,
      };
    }

    const label = result.label as SentimentLabel;
    const summary = `Sentimen terdeteksi: ${label}`;

    return {
      label,
      status: result.status,
      summary,
      scores: result.scores ?? null,
    };
  } catch (error) {
    console.warn('[AI Sentiment] Terjadi kesalahan inferensi sentimen:', error);
    return {
      label: null,
      status: 'error',
      summary: 'Gagal menganalisis sentimen teks.',
      scores: null,
    };
  }
}
