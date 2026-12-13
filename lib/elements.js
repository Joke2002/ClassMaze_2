'use strict';
// Беш стихия. Ар бир стихиянын өз бассейни бар: ал бассейн ЭЭСИНЕ гана коопсуз,
// калган төрт стихия ага тийсе өлөт (Fireboy & Watergirl механикасы 5 оюнчуга).
// pool   — картадагы бассейндин белгиси
// lever  — ушул стихиянын дарбазасын ачкан которгучтун белгиси
// gate   — ушул стихиянын дарбазасынын белгиси
const ELEMENTS = [
  { id: 'fire',      icon: '🔥', name: 'От',       poolName: 'Лава',          pool: 'F', lever: 'f', gate: '1', color: '#ff6a2b', light: '#ffd0a8', dark: '#9c2d0c' },
  { id: 'water',     icon: '💧', name: 'Суу',      poolName: 'Суу',           pool: 'W', lever: 'w', gate: '2', color: '#2f9bff', light: '#bfe2ff', dark: '#11508f' },
  { id: 'air',       icon: '🌪️', name: 'Аба',      poolName: 'Куюн',          pool: 'A', lever: 'a', gate: '3', color: '#9fe8ff', light: '#effbff', dark: '#3c8aa3' },
  { id: 'earth',     icon: '🪨', name: 'Жер',      poolName: 'Баткак',        pool: 'E', lever: 'e', gate: '4', color: '#b9853f', light: '#ead1a6', dark: '#5f3d16' },
  { id: 'lightning', icon: '⚡', name: 'Чагылган', poolName: 'Электр талаасы', pool: 'L', lever: 'l', gate: '5', color: '#ffd43b', light: '#fff4bf', dark: '#8f6b00' }
];

const ELEMENT_INDEX = Object.fromEntries(ELEMENTS.map((e, i) => [e.id, i]));
const MAX_PER_ELEMENT = 1;          // Ар бир командада ар бир стихиядан так бир оюнчу
const MAX_PLAYERS = ELEMENTS.length * 2; // эки команда × беш стихия
const START_LIVES = 5;               // жалпы командалык жашоо саны
const MAX_BONUS_LIVES = 2;            // картадан эки гана кошумча жашоо алууга болот
const MAX_LIVES = START_LIVES + MAX_BONUS_LIVES;

module.exports = { ELEMENTS, ELEMENT_INDEX, MAX_PER_ELEMENT, MAX_PLAYERS, START_LIVES, MAX_BONUS_LIVES, MAX_LIVES };
