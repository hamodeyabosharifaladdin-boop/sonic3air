function mapTikTokGiftToEffect(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.giftType === 1 && !data.repeatEnd) return null;
  const rawName = String(data.giftName || '').trim();
  const lowerName = rawName.toLowerCase();
  const giftId = Number(data.giftId || 0);
  const quantity = Math.max(1, Number(data.repeatCount || 1) || 1);
  const viewer = String(data.uniqueId || data.nickname || 'Viewer').slice(0, 40);
  let code = null;
  if (lowerName.includes('rose') || giftId === 5655) code = 'rose';
  if (!code) return null;
  return { type: 'gift', code, quantity, viewer, giftName: rawName || code, giftId, timestamp: Date.now() };
}
module.exports = { mapTikTokGiftToEffect };
