import { firebaseAuth } from '@/services/firebase';
import type { LeaveRequest } from '@/types';
import { Platform } from 'react-native';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

type LeaveAttachmentMime = 'application/pdf' | 'image/jpeg' | 'image/png';

export interface LeaveAttachmentInput {
  name: string;
  size: number;
  mimeType: LeaveAttachmentMime;
  /** Android/iOS: URI file lokal (dikirim lewat FormData `{ uri, name, type }`). */
  uri?: string;
  /** Web: isi file sebagai Blob. */
  blob?: Blob;
}

/** Jenis file dari 8 byte pertama (magic bytes), sama dengan pemeriksaan di server. */
function detectAttachmentMime(bytes: Uint8Array): LeaveAttachmentMime | undefined {
  const header = Array.from(bytes.subarray(0, 8), value => value.toString(16).padStart(2, '0')).join('');
  return header.startsWith('255044462d') ? 'application/pdf'
    : header.startsWith('ffd8ff') ? 'image/jpeg'
    : header === '89504e470d0a1a0a' ? 'image/png' : undefined;
}

export async function pickLeaveAttachment(): Promise<LeaveAttachmentInput | null> {
  const { getDocumentAsync } = await import('expo-document-picker');
  const result = await getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png'],
    copyToCacheDirectory: true,
    base64: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;

  let size: number;
  let header: Uint8Array;
  let blob: Blob | undefined;
  if (Platform.OS === 'web') {
    blob = asset.file;
    size = blob?.size ?? 0;
    header = blob && size > 0 ? new Uint8Array(await blob.slice(0, 8).arrayBuffer()) : new Uint8Array();
  } else {
    // Android/iOS: jangan memakai File.slice()/Blob dari bytes. Blob React Native tidak mendukung
    // ArrayBuffer ("Creating blobs from 'ArrayBuffer' ... are not supported"). Header dibaca lewat FileHandle.
    const { File, FileMode } = await import('expo-file-system');
    const file = new File(asset.uri);
    size = file.size ?? asset.size ?? 0;
    if (size > 0) {
      const handle = file.open(FileMode.ReadOnly);
      try {
        header = await handle.readBytes(8);
      } finally {
        handle.close();
      }
    } else {
      header = new Uint8Array();
    }
  }

  if (size < 1 || size > MAX_ATTACHMENT_BYTES) {
    throw new Error('Pilih lampiran dengan ukuran maksimal 5 MB.');
  }
  const mime = detectAttachmentMime(header);
  if (!mime || (asset.mimeType && asset.mimeType !== 'application/octet-stream' && asset.mimeType !== mime)) {
    throw new Error('Isi lampiran harus berupa PDF, JPG, atau PNG yang valid.');
  }
  return Platform.OS === 'web' && blob
    ? { name: asset.name, size, mimeType: mime, blob: blob.slice(0, size, mime) }
    : { name: asset.name, size, mimeType: mime, uri: asset.uri };
}

export function formatLeaveAttachmentSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function leaveAccess() {
  const baseUrl = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  const user = firebaseAuth?.currentUser;
  if (!baseUrl || !user) throw new Error('Server izin atau autentikasi belum tersedia.');
  return { url: `${baseUrl}/api/attendance/leave-requests`, authorization: `Bearer ${await user.getIdToken()}` };
}

export async function submitLeaveRequest(input: Pick<LeaveRequest, 'sessionId' | 'reason' | 'category' | 'sentiment' | 'aiAnalysis'>,
  attachment?: LeaveAttachmentInput): Promise<LeaveRequest> {
  const { url, authorization } = await leaveAccess();
  const form = attachment ? new FormData() : undefined;
  if (form && attachment) {
    form.append('data', JSON.stringify({ ...input, attachmentName: attachment.name }));
    if (attachment.blob) {
      form.append('attachment', attachment.blob, attachment.name);
    } else if (attachment.uri) {
      // fetch global SDK 58 (expo/fetch) tidak mendukung part { uri }; part harus punya bytes().
      // Byte file dibaca langsung dari expo-file-system tanpa membuat Blob dari ArrayBuffer.
      const { File } = await import('expo-file-system');
      const fileUri = attachment.uri;
      form.append('attachment', {
        name: attachment.name,
        type: attachment.mimeType,
        bytes: () => new File(fileUri).bytes(),
      } as unknown as Blob);
    } else {
      throw new Error('Lampiran tidak dapat dibaca. Pilih ulang file.');
    }
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...(!form ? { 'Content-Type': 'application/json' } : {}), Authorization: authorization },
    body: form ?? JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.id) throw new Error(payload.error ||
    (response.status === 413 ? 'Ukuran lampiran maksimal 5 MB.' : 'Pengajuan izin gagal disimpan.'));
  return payload as LeaveRequest;
}

export async function openLeaveAttachment(leave: Pick<LeaveRequest, 'id' | 'attachmentPath' | 'attachmentName'>) {
  if (!leave.attachmentPath) throw new Error('File asli tidak tersedia untuk lampiran lama ini.');
  const { url, authorization } = await leaveAccess();
  const response = await fetch(`${url}/${encodeURIComponent(leave.id)}/attachment`, {
    headers: { Authorization: authorization },
  });
  if (!response.ok) throw new Error(response.status === 403 ? 'Anda tidak memiliki akses ke lampiran ini.'
    : 'Lampiran tidak dapat dibuka. Periksa koneksi dan coba lagi.');
  if (Platform.OS === 'web') {
    const objectUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = leave.attachmentName ?? 'lampiran';
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return;
  }
  const { File, Paths } = await import('expo-file-system');
  const sharing = await import('expo-sharing');
  if (!await sharing.isAvailableAsync()) throw new Error('Perangkat tidak dapat membuka lampiran.');
  const mimeType = response.headers.get('content-type') ?? undefined;
  const extension = mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : 'jpg';
  const file = new File(Paths.cache, `bukti-izin-${Date.now()}.${extension}`);
  try {
    file.write(new Uint8Array(await response.arrayBuffer()));
    await sharing.shareAsync(file.uri, { mimeType, dialogTitle: 'Buka lampiran izin' });
  } finally {
    if (file.exists) file.delete();
  }
}
