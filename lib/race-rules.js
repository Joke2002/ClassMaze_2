'use strict';

// Старт разрешён, если есть хотя бы одна полная команда; вторая либо отсутствует,
// либо тоже полностью собрана. Частичная команда не блокирует игру молча.
function evaluateTeamStart(counts, missingByTeam, teamSize = 5) {
  const activeTeams = [];
  const invalidTeams = [];
  for (let team = 0; team < counts.length; team++) {
    const count = Number(counts[team]) || 0;
    if (count === 0) continue;
    activeTeams.push(team);
    if (count !== teamSize || (missingByTeam[team] || []).length > 0) invalidTeams.push(team);
  }
  return { ready: activeTeams.length > 0 && invalidTeams.length === 0, activeTeams, invalidTeams };
}

const GAS_ACTIVE_MS = 5000;
const GAS_SAFE_MS = 3000;
const GAS_CYCLE_MS = GAS_ACTIVE_MS + GAS_SAFE_MS;

// Газ активен 5 секунд, затем безопасен 3 секунды. Время берётся от старта раунда.
function isGasActive(elapsedMs) {
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  return elapsed % GAS_CYCLE_MS < GAS_ACTIVE_MS;
}

// Идентификатор чекпоинта — это ID маркера, а не порядок прохождения.
function firstTouchedCheckpoint(checkpoints, body, hitTest) {
  return checkpoints.find(cp => hitTest(body, cp.rect)) || null;
}

module.exports = { evaluateTeamStart, GAS_ACTIVE_MS, GAS_SAFE_MS, GAS_CYCLE_MS, isGasActive, firstTouchedCheckpoint };
