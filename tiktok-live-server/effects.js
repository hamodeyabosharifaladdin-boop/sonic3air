// In-game effects a gift can be bound to. Each effect is a list of game calls: [code, perGiftQuantity].
// perGiftQuantity = true means the call is repeated for every gift in a streak (rings, lives).
// The codes are understood by s3air_trigger_gift_effect (CrowdControlClient.cpp).
const EFFECTS = [
  { id: 'none',            group: 'عام',        label: 'بدون تأثير (إشعار فقط)', calls: [] },
  { id: 'rings5',          group: 'حلقات',      label: '+5 حلقات',                calls: [['gg', true]] },
  { id: 'rings10',         group: 'حلقات',      label: '+10 حلقات',               calls: [['rose', true]] },
  { id: 'rings50',         group: 'حلقات',      label: '+50 حلقة',                calls: [['doughnut', true]] },
  { id: 'rings100',        group: 'حلقات',      label: '+100 حلقة',               calls: [['rings_100', true]] },
  { id: 'rings999',        group: 'حلقات',      label: '999 حلقة',                calls: [['rings_999', false]] },
  { id: 'life1',           group: 'حياة',       label: '+1 حياة',                 calls: [['panda', true]] },
  { id: 'speed30',         group: 'مؤقت 30ث',   label: 'سرعة 30 ثانية',           calls: [['ice_cream', false]], timed: true },
  { id: 'invincible30',    group: 'مؤقت 30ث',   label: 'مناعة 30 ثانية',          calls: [['invincibility', false]], timed: true },
  { id: 'shield_classic',  group: 'دروع',       label: 'درع كلاسيكي',             calls: [['finger_heart', false]] },
  { id: 'shield_lightning',group: 'دروع',       label: 'درع البرق',               calls: [['gamepad', false]] },
  { id: 'shield_fire',     group: 'دروع',       label: 'درع النار',               calls: [['shield_fire', false]] },
  { id: 'shield_bubble',   group: 'دروع',       label: 'درع الفقاعة',             calls: [['shield_bubble', false]] },
  { id: 'chase30',         group: 'خطر',        label: 'مطاردة Eggman 30 ثانية',  calls: [['exe_chase', false]], timed: true, chase: true },
  { id: 'random_box',      group: 'صناديق',     label: 'صندوق عشوائي',            calls: [['spawn_random_box', false]] },
  { id: 'ring_box',        group: 'صناديق',     label: 'صندوق 10 حلقات',          calls: [['spawn_ring_box', false]] },
  // Combos that reproduce the original gift effects
  { id: 'combo_hat',       group: 'كومبو',      label: 'مناعة + سرعة 30ث',        calls: [['hat', false]], timed: true },
  { id: 'combo_confetti',  group: 'كومبو',      label: '+100 حلقة + درع النار',   calls: [['confetti', true]] },
  { id: 'combo_sunglasses',group: 'كومبو',      label: 'درع فقاعة + مناعة + سرعة',calls: [['sunglasses', false]], timed: true },
  { id: 'combo_rocket',    group: 'كومبو',      label: '+50 حلقة + مناعة 30ث',    calls: [['rocket', true]], timed: true },
  { id: 'combo_galaxy',    group: 'كومبو',      label: '999 حلقة + 5 أرواح + برق + مناعة + سرعة', calls: [['galaxy', true]], timed: true }
];

// Original gifts and their default effect: key -> [name, emoji, effect id]
const BUILTIN_GIFTS = {
  rose:         ['Rose', '🌹', 'rings10'],
  gg:           ['GG', '🎮', 'rings5'],
  ice_cream:    ['Ice Cream', '🍦', 'speed30'],
  finger_heart: ['Finger Heart', '🫰', 'shield_classic'],
  panda:        ['Panda', '🐼', 'life1'],
  gamepad:      ['Gamepad', '🕹️', 'shield_lightning'],
  doughnut:     ['Doughnut', '🍩', 'rings50'],
  hat:          ['Hat and Mustache', '🎩', 'combo_hat'],
  confetti:     ['Confetti', '🎉', 'combo_confetti'],
  sunglasses:   ['Sunglasses', '😎', 'combo_sunglasses'],
  rocket:       ['Rocket', '🚀', 'combo_rocket'],
  galaxy:       ['Galaxy', '🌌', 'combo_galaxy'],
  heart_me:     ['Heart Me', '💀', 'chase30']
};

const byId = new Map(EFFECTS.map((e) => [e.id, e]));

// Game calls for an effect and a gift quantity: [{ code, quantity }]
function resolveCalls(effectId, quantity) {
  const effect = byId.get(effectId);
  if (!effect) return [];
  const q = Math.max(1, Math.min(999, Number(quantity) || 1));
  return effect.calls.map(([code, perGift]) => ({ code, quantity: perGift ? q : 1 }));
}

module.exports = { EFFECTS, BUILTIN_GIFTS, resolveCalls, hasEffect: (id) => byId.has(id), getEffect: (id) => byId.get(id) };
