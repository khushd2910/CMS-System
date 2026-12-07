const POSTAL_DIRECTORY_URL = "https://api.postalpincode.in";
const REQUEST_TIMEOUT_MS = 8000;

async function lookup(path, { signal } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
  signal?.addEventListener("abort", abort, { once: true });

  try {
    const response = await fetch(`${POSTAL_DIRECTORY_URL}${path}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Postal directory returned HTTP ${response.status}.`);
    const body = await response.json();
    const result = Array.isArray(body) ? body[0] : null;
    if (!result || !["Success", "Error"].includes(result.Status)) {
      throw new Error("Postal directory returned an invalid response.");
    }
    if (result.Status === "Error") return [];
    if (!Array.isArray(result.PostOffice)) throw new Error("Postal directory returned an invalid office list.");
    return result.PostOffice.map((office) => ({
      name: typeof office.Name === "string" ? office.Name.trim() : "",
      district: typeof office.District === "string" ? office.District.trim() : "",
      state: typeof office.State === "string" ? office.State.trim() : "",
      country: typeof office.Country === "string" ? office.Country.trim() : "",
      block: typeof office.Block === "string" ? office.Block.trim() : "",
      pinCode: String(office.Pincode || "").trim(),
    })).filter((office) => office.name && /^[1-9]\d{5}$/.test(office.pinCode));
  } catch (error) {
    if (signal?.aborted) throw error;
    if (controller.signal.aborted) throw new Error("Postal directory lookup timed out.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export const postalDirectoryService = {
  byPinCode: (pinCode, options) => lookup(`/pincode/${encodeURIComponent(pinCode)}`, options),
  byPostOffice: (name, options) => lookup(`/postoffice/${encodeURIComponent(name)}`, options),
};
