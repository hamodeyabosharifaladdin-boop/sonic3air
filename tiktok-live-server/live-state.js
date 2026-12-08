// Viewer interaction state: likes (Top 4 + ring box every 200), shares (random box every 5), joiners
const LIKES_PER_BOX = 200;
const SHARES_PER_BOX = 5;

function createLiveState(emit) {
  const likers = new Map(); // id -> { name, count }
  let totalLikes = 0;
  let totalShares = 0;

  function topLikers() {
    return [...likers.values()].sort((a, b) => b.count - a.count).slice(0, 4).map((l) => ({ name: l.name, count: l.count, avatar: l.avatar || null }));
  }

  function stats() {
    return {
      type: 'stats',
      topLikers: topLikers(),
      totalLikes,
      likeProgress: totalLikes % LIKES_PER_BOX,
      likesPerBox: LIKES_PER_BOX,
      totalShares,
      shareProgress: totalShares % SHARES_PER_BOX,
      sharesPerBox: SHARES_PER_BOX
    };
  }

  return {
    stats,
    member(name, avatar) {
      emit({ type: 'member', viewer: name, avatar: avatar || null, timestamp: Date.now() });
    },
    like(id, name, amount, avatar) {
      amount = Math.max(1, Math.floor(Number(amount) || 1));
      const entry = likers.get(id) || { name, count: 0 };
      entry.name = name;
      if (avatar) entry.avatar = avatar;
      entry.count += amount;
      likers.set(id, entry);
      const boxesBefore = Math.floor(totalLikes / LIKES_PER_BOX);
      totalLikes += amount;
      emit(stats());
      // One box per 200 likes, even if one event crosses several marks
      const boxes = Math.floor(totalLikes / LIKES_PER_BOX) - boxesBefore;
      for (let i = 0; i < boxes; i++) emit({ type: 'event', code: 'spawn_ring_box', viewer: name, avatar: avatar || null, timestamp: Date.now() });
    },
    share(name, avatar) {
      totalShares += 1;
      emit(stats());
      if (totalShares % SHARES_PER_BOX === 0) emit({ type: 'event', code: 'spawn_random_box', viewer: name, avatar: avatar || null, timestamp: Date.now() });
    },
    reset() { likers.clear(); totalLikes = 0; totalShares = 0; emit(stats()); }
  };
}

module.exports = { createLiveState, LIKES_PER_BOX, SHARES_PER_BOX };
