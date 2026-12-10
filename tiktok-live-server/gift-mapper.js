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
  const groupId = data.groupId && data.groupId !== '0' ? data.groupId : '';
  const key = [sender.uniqueId || sender.displayId || data.uniqueId || sender.userId || sender.id || data.userId, data.giftId || data.giftName, groupId].join('|');
  let streak = streaks.get(key);
  // Without a groupId, a lower count or a finished entry means a new streak has started
  if (!streak || (!groupId && (streak.ended || count < streak.count))) {
    streak = { count: 0 };
  }
  const added = Math.max(0, count - streak.count);
  streaks.set(key, { count: Math.max(count, streak.count), ended: Boolean(data.repeatEnd), seen: now });
  return added;
}

// First usable http(s) URL of a TikTok image object ({ url: [...] } in v2, { urlList: [...] } in v1) or a plain string
function imageUrl(img) {
  if (!img) return null;
  if (typeof img === 'string') return /^https?:\/\//i.test(img) ? img : null;
  const list = img.url || img.urlList || img.urls || [];
  const first = (Array.isArray(list) ? list : [list]).find((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
  return first || null;
}

// Viewer avatar from a gift / like / member / share event
function avatarOf(data) {
  const u = (data && (data.user || data)) || {};
  return imageUrl(u.profilePicture) || imageUrl(u.profilePictureUrl) || imageUrl(u.profilePictureMedium) || imageUrl(u.avatarThumb) || imageUrl(data && data.profilePictureUrl) || null;
}

function mapTikTokGiftToEffect(data) {
  if (!data || typeof data !== 'object') return null;
  // tiktok-live-connector 2.5 sends the protocol message as is (data.gift, user.displayId); older shapes had
  // giftDetails or flat fields. Accept all of them.
  const gift = data.gift || {};
  const details = data.giftDetails || { giftName: gift.name, giftType: gift.type || undefined, diamondCount: gift.diamondCount, giftImage: gift.image, icon: gift.icon };
  const sender = data.user || {};
  const rawName = String(details.giftName || data.giftName || data.extendedGiftInfo?.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const giftId = Number(data.giftId || 0);
  const count = Math.max(1, Number(data.repeatCount || 1) || 1);
  const viewer = String(sender.uniqueId || sender.displayId || data.uniqueId || sender.nickname || data.nickname || 'Viewer').slice(0, 40);
  const key = lowerName.replace(/[^a-z0-9]+/g, ' ').trim();
  const builtin = GIFT_NAMES.get(key) || (giftId === 5655 ? 'rose' : null);
  // Gifts that are not built in still go through (catalog + notification); they get a key of their own
  const code = builtin || key.replace(/ +/g, '_').slice(0, 40) || (giftId ? 'gift_' + giftId : null);
  if (!code) return null;
  const isBuiltin = Boolean(builtin);
  const giftType = details.giftType ?? data.giftType ?? data.extendedGiftInfo?.type;
  const quantity = giftType === 1 ? newRepeats(data, count) : count;
  if (!quantity) return null;
  const giftImage = imageUrl(details.giftImage) || imageUrl(details.icon) || imageUrl(data.giftPictureUrl) || imageUrl(data.extendedGiftInfo && data.extendedGiftInfo.image) || null;
  const diamonds = Number(details.diamondCount || data.diamondCount || data.extendedGiftInfo?.diamond_count || 0) || null;
  return { type: 'gift', code, builtin: isBuiltin, quantity, viewer, avatar: avatarOf(data), giftName: rawName || code, giftImage, diamonds, giftId, timestamp: Date.now() };
}
module.exports = { mapTikTokGiftToEffect, avatarOf, imageUrl };
