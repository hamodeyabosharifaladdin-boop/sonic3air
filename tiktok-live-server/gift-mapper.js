// Exact gift names (lower case, punctuation removed) -> effect code
const GIFT_NAMES = new Map([
  ['rose', 'rose'],
  ['gg', 'gg'],
  ['ice cream cone', 'ice_cream'],
  ['ice cream', 'ice_cream'],
  ['finger heart', 'finger_heart'],
  ['panda', 'panda'],
  ['gamepad', 'gamepad'],
  ['game controller', 'gamepad'],
  ['doughnut', 'doughnut'],
  ['donut', 'doughnut'],
  ['donuts', 'doughnut'],
  ['hat and mustache', 'hat'],
  ['confetti', 'confetti'],
  ['sunglasses', 'sunglasses'],
  ['rocket', 'rocket'],
  ['galaxy', 'galaxy']
]);

function mapTikTokGiftToEffect(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.giftType === 1 && !data.repeatEnd) return null;
  const rawName = String(data.giftName || '').trim();
  const lowerName = rawName.toLowerCase();
  const giftId = Number(data.giftId || 0);
  const quantity = Math.max(1, Number(data.repeatCount || 1) || 1);
  const viewer = String(data.uniqueId || data.nickname || 'Viewer').slice(0, 40);
  const key = lowerName.replace(/[^a-z0-9]+/g, ' ').trim();
  const code = GIFT_NAMES.get(key) || (giftId === 5655 ? 'rose' : null);
  if (!code) {
    console.log('[gift] Unmapped gift: "' + rawName + '" (id ' + giftId + ')');
    return null;
  }
  return { type: 'gift', code, quantity, viewer, giftName: rawName || code, giftId, timestamp: Date.now() };
}
module.exports = { mapTikTokGiftToEffect };
