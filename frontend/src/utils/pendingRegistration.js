let pendingRegistration = null;

export function setPendingRegistration(details) {
  pendingRegistration = details ? { ...details } : null;
}

export function getPendingRegistration(email) {
  if (!pendingRegistration || pendingRegistration.email !== email) return null;
  return pendingRegistration;
}

export function clearPendingRegistration(email) {
  if (pendingRegistration?.email === email) pendingRegistration = null;
}
