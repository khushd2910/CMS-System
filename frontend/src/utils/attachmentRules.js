// What the server accepts for an attachment (see backend/controller/attachment.controller.js).
// The server checks again; checking here just saves the person a slow upload that would be refused.

export const FILE_TYPE_LABELS = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "video/mp4": "MP4",
  "video/webm": "WEBM",
  "video/quicktime": "MOV",
};
export const ALLOWED_TYPES = Object.keys(FILE_TYPE_LABELS);
export const ALLOWED_TYPES_SUMMARY = "JPG, PNG, WEBP, PDF, DOC, DOCX, MP4, WEBM or MOV";
export const ACCEPT_ATTRIBUTE = [
  ".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.mp4,.webm,.mov",
  ...ALLOWED_TYPES,
].join(",");
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_ON_NEW_GRIEVANCE = 5;
// The server refuses a sixth file on any grievance (attachment.controller.js).
export const MAX_ATTACHMENTS_PER_GRIEVANCE = 5;
const EXTENSION_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

const GENERIC_DECLARED_TYPES = new Set(["", "application/octet-stream", "application/zip", "application/x-zip-compressed"]);

export function fileMimeType(file) {
  const declared = String(file?.type || "").toLowerCase();
  const extension = String(file?.name || "").split(".").pop().toLowerCase();
  if (GENERIC_DECLARED_TYPES.has(declared)) return EXTENSION_TYPES[extension] || "";
  return declared;
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Returns a message when the file cannot be uploaded, or "" when it is fine.
export function checkAttachmentFile(file) {
  if (!file) return "Choose a file first.";
  if (!ALLOWED_TYPES.includes(fileMimeType(file))) return `${file.name}: only ${ALLOWED_TYPES_SUMMARY} files are allowed.`;
  if (file.size > MAX_BYTES) return `${file.name}: the file is larger than 10 MB.`;
  if (file.size === 0) return `${file.name}: the file is empty.`;
  return "";
}

export const typeLabel = (fileType) => {
  if (FILE_TYPE_LABELS[fileType]) return FILE_TYPE_LABELS[fileType];
  if (fileType?.startsWith("image/")) return "Image";
  if (fileType?.startsWith("video/")) return "Video";
  return "File";
};

export const isVideoType = (fileType) => String(fileType || "").startsWith("video/");
export const isWordType = (fileType) =>
  fileType === "application/msword" ||
  fileType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
