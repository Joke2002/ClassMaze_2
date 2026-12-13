'use strict';

// Командалык жашоону ар дайым бүтүн сан жана көрсөтүлгөн чектерде кармайбыз.
function loseLife(current) {
  return Math.max(0, Math.floor(Number(current) || 0) - 1);
}

function gainLife(current, maximum) {
  const max = Math.max(0, Math.floor(Number(maximum) || 0));
  return Math.min(max, Math.max(0, Math.floor(Number(current) || 0)) + 1);
}

module.exports = { loseLife, gainLife };
