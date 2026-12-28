import Icon from "@/components/Icon";
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  WARN_ATTACHMENT_BYTES,
} from "@/lib/mime";
import { formatBytes } from "@/lib/parse";

// Read picked files into { filename, mimeType, size, data(base64) } for
// /api/send. Gmail caps a whole mail at 25MB; base64 inflates files by
// ~33%, so MailChat caps total file size at 18MB and warns past 10MB.
export async function filesToAttachments(fileList, existing = []) {
  const files = [...(fileList || [])];
  if (!files.length) return { attachments: existing, error: null, warning: null };
  if (existing.length + files.length > MAX_ATTACHMENTS) {
    return {
      attachments: existing,
      error: `Attach at most ${MAX_ATTACHMENTS} files.`,
      warning: null,
    };
  }
  const existingBytes = existing.reduce((sum, file) => sum + (file.size || 0), 0);
  const newBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (existingBytes + newBytes > MAX_ATTACHMENT_BYTES) {
    return {
      attachments: existing,
      error: `Files are too large together (${formatBytes(existingBytes + newBytes)}). Gmail's limit is 25MB per mail, so MailChat caps attachments at ${formatBytes(MAX_ATTACHMENT_BYTES)}.`,
      warning: null,
    };
  }
  const read = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve({
          filename: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          data: String(reader.result || "").split(",")[1] || "",
        });
      reader.onerror = () => reject(new Error(file.name));
      reader.readAsDataURL(file);
    });
  try {
    const added = await Promise.all(files.map(read));
    const total = existingBytes + newBytes;
    return {
      attachments: [...existing, ...added],
      error: null,
      warning:
        total > WARN_ATTACHMENT_BYTES
          ? `Large attachments (${formatBytes(total)}) — sending may take a while.`
          : null,
    };
  } catch (error) {
    return {
      attachments: existing,
      error: `Couldn't read ${error.message}. Try attaching it again.`,
      warning: null,
    };
  }
}

export function AttachmentChips({ attachments, onRemove }) {
  if (!attachments?.length) return null;
  return (
    <div className="composer-attachments">
      {attachments.map((file, index) => (
        <span className="composer-attachment-chip" key={`${file.filename}-${index}`}>
          <Icon name="attach" size={14} />
          <span className="attachment-name">{file.filename}</span>
          <span className="attachment-size">{formatBytes(file.size)}</span>
          <button
            type="button"
            aria-label={`Remove ${file.filename}`}
            onClick={() => onRemove(index)}
          >
            <Icon name="x" size={13} />
          </button>
        </span>
      ))}
    </div>
  );
}
