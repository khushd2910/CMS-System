import { ApiError, BASE_URL, request, requestBlob } from "./apiClient";
import { tokenStorage } from "./tokenStorage";

const UPLOAD_TIMEOUT_MS = 60000; // a 10 MB file needs longer than a normal request

export const attachmentService = {
  list: (grievanceId) =>
    request(`/grievances/${encodeURIComponent(grievanceId)}/attachments?limit=100`, { auth: true }),
  download: (attachmentId) =>
    requestBlob(`/attachments/${encodeURIComponent(attachmentId)}/file`, { timeoutMs: UPLOAD_TIMEOUT_MS }),
  // The server reads the file from a form field named "file".
  upload: (grievanceId, file, { onProgress, signal } = {}) => {
    const form = new FormData();
    form.append("file", file);
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      let settled = false;
      const finish = (callback, value) => { if (!settled) { settled = true; callback(value); } };
      const abort = () => { xhr.abort(); finish(reject, new ApiError({ status: 0, code: "ABORTED", message: "Upload canceled." })); };
      if (signal?.aborted) return abort();
      signal?.addEventListener("abort", abort, { once: true });
      xhr.open("POST", `${BASE_URL}/grievances/${encodeURIComponent(grievanceId)}/attachments`);
      xhr.timeout = UPLOAD_TIMEOUT_MS;
      xhr.setRequestHeader("Accept", "application/json");
      const token = tokenStorage.get();
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.(event.loaded / event.total);
      };
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* handled as a generic error below */ }
        if (xhr.status >= 200 && xhr.status < 300) return finish(resolve, data);
        finish(reject, new ApiError({ status: xhr.status, message: data?.message || `Upload failed with status ${xhr.status}.`, serverCode: data?.code, serverData: data }));
      };
      xhr.onerror = () => finish(reject, new ApiError({ status: 0, code: "NETWORK", message: "Could not reach the server." }));
      xhr.ontimeout = () => finish(reject, new ApiError({ status: 0, code: "TIMEOUT", message: "The upload timed out." }));
      xhr.onabort = () => finish(reject, new ApiError({ status: 0, code: "ABORTED", message: "Upload canceled." }));
      xhr.send(form);
    });
  },
  remove: (attachmentId) =>
    request(`/attachments/${encodeURIComponent(attachmentId)}`, { method: "DELETE", auth: true }),
};
