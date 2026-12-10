// "Games & Mods" library. Every entry is original (rules on top of the existing game effects, existing pixel icons).
// To add an entry, append it here, or drop a JSON file with the same shape (one object or a list) in DATA_DIR/mods/.
// kind: game | interaction | mod. rules: see interactions.js. A locked entry is always on and has no rules.
const comment = (keyword, action, alert, cooldownSec) => ({ trigger: { type: 'comment', keyword }, action, alert, cooldownSec });
const likes = (every, action, alert) => ({ trigger: { type: 'likes', every }, action, alert });
const gift = (giftKey, action, alert) => ({ trigger: { type: 'gift', giftKey }, action, alert });

module.exports = [
  { id: 'sonic3air', kind: 'game', category: 'منصات', title: 'Sonic 3 A.I.R.', description: 'اللعبة الأساسية. كل التفاعلات تطبق داخلها.', icon: 'gamepad/pad', locked: true, rules: [] },
  { id: 'start_signal', kind: 'game', category: 'تحديات', title: 'إشارة البداية', description: 'تعليق START يعلن بدء الجولة.', icon: 'reactions/live', rules: [comment('START', { type: 'none' }, 'انطلقت الجولة!', 30)] },
  { id: 'chaos_round', kind: 'game', category: 'تحديات', title: 'جولة الفوضى', description: 'كل 300 إعجاب يسقط صندوق عشوائي.', icon: 'reactions/box', rules: [likes(300, { type: 'random_box', value: 1 }, 'جولة فوضى!')] },
  { id: 'boss_call', kind: 'game', category: 'تحديات', title: 'استدعاء المطاردة', description: 'تعليق BOSS يبدأ مطاردة Eggman (مرة كل دقيقة).', icon: 'gifts/heart_me', rules: [comment('BOSS', { type: 'chase' }, 'Eggman قادم!', 60)] },
  { id: 'ring_word', kind: 'interaction', category: 'تعليقات', title: 'كلمة الحلقات', description: 'تعليق RING يمنح 5 حلقات (مرة كل 15 ثانية).', icon: 'reactions/coin', rules: [comment('RING', { type: 'rings', value: 5 }, '+5 حلقات من التعليقات', 15)] },
  { id: 'shield_word', kind: 'interaction', category: 'تعليقات', title: 'نداء الدرع', description: 'تعليق "درع" يمنح درعاً (مرة كل 30 ثانية).', icon: 'badges/blue', rules: [comment('درع', { type: 'shield_classic' }, 'درع من الجمهور', 30)] },
  { id: 'like_rings', kind: 'interaction', category: 'إعجابات', title: 'مكافأة الإعجابات', description: 'كل 100 إعجاب = 10 حلقات.', icon: 'reactions/heart', rules: [likes(100, { type: 'rings', value: 10 }, 'مكافأة 100 إعجاب')] },
  { id: 'like_power', kind: 'interaction', category: 'إعجابات', title: 'قوة الجمهور', description: 'كل 500 إعجاب = مناعة 30 ثانية.', icon: 'reactions/star', rules: [likes(500, { type: 'invincible' }, 'قوة الجمهور!')] },
  { id: 'rose_double', kind: 'mod', category: 'هدايا', title: 'وردة مضاعفة', description: 'كل Rose تمنح 20 حلقة بدل التأثير المربوط بها.', icon: 'gifts/rose', rules: [gift('rose', { type: 'rings', value: 20 }, 'وردة مضاعفة')] },
  { id: 'heart_speed', kind: 'mod', category: 'هدايا', title: 'قلب السرعة', description: 'Finger Heart يمنح سرعة 30 ثانية بدل الدرع.', icon: 'gifts/finger_heart', rules: [gift('finger_heart', { type: 'speed' }, 'سرعة خاصة')] }
];
