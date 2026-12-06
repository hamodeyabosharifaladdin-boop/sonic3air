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
  ['galaxy', 'galaxy'],
  ['heart me', 'heart_me'],
  ['heart_me', 'heart_me']
]);

// Repeat count already applied per running gift streak
const streaks = new Map();
const STREAK_TIMEOUT_MS = 30000;

// Streak gifts (giftType 1) send a growing repeatCount. Apply only what is new on each event,
// so nothing depends on repeatEnd ever arriving and nothing is counted twice.
function newRepeats(data, count) {
  const now = Date.now();
  for (const [key, streak] of streaks) {
    if (now - streak.seen > STREAK_TIMEOUT_MS) streaks.delete(key);
  }
  const sender = data.user || {};
  const key = [sender.uniqueId || data.uniqueId || sender.userId || data.userId, data.giftId || data.giftName, data.groupId || ''].join('|');
  let streak = streaks.get(key);
  // Without a groupId, a lower count or a finished entry means a new streak has started
  if (!streak || (!data.groupId && (streak.ended || count < streak.count))) {
    streak = { count: 0 };
  }
  const added = Math.max(0, count - streak.count);
  streaks.set(key, { count: Math.max(count, streak.count), ended: Boolean(data.repeatEnd), seen: now });
  return added;
}

function mapTikTokGiftToEffect(data) {
  if (!data || typeof data !== 'object') return null;
  // v2 puts details in giftDetails and the sender in user; v1 had them flat. Accept both.
  const details = data.giftDetails || {};
  const sender = data.user || {};
  const rawName = String(details.giftName || data.giftName || data.extendedGiftInfo?.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const giftId = Number(data.giftId || 0);
  const count = Math.max(1, Number(data.repeatCount || 1) || 1);
  const viewer = String(sender.uniqueId || data.uniqueId || sender.nickname || data.nickname || 'Viewer').slice(0, 40);
  const key = lowerName.replace(/[^a-z0-9]+/g, ' ').trim();
  const code = GIFT_NAMES.get(key) || (giftId === 5655 ? 'rose' : null);
  if (!code) {
    console.log('[gift] Unmapped gift: "' + rawName + '" (id ' + giftId + ')');
    return null;
  }
  const giftType = details.giftType ?? data.giftType ?? data.extendedGiftInfo?.type;
  const quantity = giftType === 1 ? newRepeats(data, count) : count;
  if (!quantity) return null;
  return { type: 'gift', code, quantity, viewer, giftName: rawName || code, giftId, timestamp: Date.now() };
}
module.exports = { mapTikTokGiftToEffect };
