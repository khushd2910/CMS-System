// Turns a failed attachment upload into a message the citizen (and whoever sets up the server) can act on.
// Returns { message, serverSide }. serverSide is true for 5xx answers, which usually mean file storage
// (Cloudinary) is not set up or not reachable on the server, not that the file itself is wrong.
export function describeUploadError(error) {
  if (error?.code === "TIMEOUT") return { message: "The upload took too long.", serverSide: false };
  if (error?.status === 0) return { message: "Could not reach the server.", serverSide: false };
  if (error?.status === 502) return { message: `The file storage service refused the upload or is unavailable (${error.message})`, serverSide: true };
  if (error?.status >= 500) return { message: `The server could not store the file (${error.message})`, serverSide: true };
  return { message: error?.message || "The upload failed.", serverSide: false };
}
