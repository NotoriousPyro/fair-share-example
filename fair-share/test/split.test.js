import test from 'node:test';
import assert from 'node:assert/strict';
import { settle } from '../split.js';

// Payments whose order does not matter, compared as sets.
function samePayments(actual, expected) {
  const key = (p) => `${p.from}>${p.to}:${p.amount}`;
  assert.deepEqual(actual.map(key).sort(), expected.map(key).sort());
}

test('no expenses, no payments', () => {
  assert.deepEqual(settle([]), []);
});

test('an even split, payer outside the people', () => {
  const payments = settle([{ payer: 'A', amount: 100, people: ['B', 'C'] }]);
  samePayments(payments, [
    { from: 'B', to: 'A', amount: 50 },
    { from: 'C', to: 'A', amount: 50 },
  ]);
});

test('cents that do not divide evenly go to the first people', () => {
  const payments = settle([{ payer: 'A', amount: 100, people: ['B', 'C', 'D'] }]);
  samePayments(payments, [
    { from: 'B', to: 'A', amount: 34 },
    { from: 'C', to: 'A', amount: 33 },
    { from: 'D', to: 'A', amount: 33 },
  ]);
  const total = payments.reduce((sum, p) => sum + p.amount, 0);
  assert.equal(total, 100, 'nothing is lost');
});

test('the payer can be one of the people', () => {
  const payments = settle([{ payer: 'A', amount: 100, people: ['A', 'B'] }]);
  assert.deepEqual(payments, [{ from: 'B', to: 'A', amount: 50 }]);
});

test('someone who paid and owes nets out and needs no payment', () => {
  const payments = settle([
    { payer: 'A', amount: 100, people: ['A', 'B'] },
    { payer: 'B', amount: 100, people: ['B', 'C'] },
  ]);
  assert.deepEqual(payments, [{ from: 'C', to: 'A', amount: 50 }]);
});

test('one debtor can pay several creditors', () => {
  const payments = settle([
    { payer: 'A', amount: 100, people: ['B'] },
    { payer: 'C', amount: 100, people: ['B'] },
  ]);
  samePayments(payments, [
    { from: 'B', to: 'A', amount: 100 },
    { from: 'B', to: 'C', amount: 100 },
  ]);
});

test('a trip with several expenses settles with few payments', () => {
  const payments = settle([
    { payer: 'A', amount: 5000, people: ['A', 'B', 'C', 'D'] },
    { payer: 'B', amount: 2500, people: ['B', 'C'] },
    { payer: 'C', amount: 1000, people: ['A', 'B', 'C'] },
  ]);
  // Net balances: A +3416, B -333, C -1833, D -1250.
  samePayments(payments, [
    { from: 'C', to: 'A', amount: 1833 },
    { from: 'D', to: 'A', amount: 1250 },
    { from: 'B', to: 'A', amount: 333 },
  ]);
  assert.ok(payments.length <= 3, 'at most one payment less than people involved');
});

test('payments settle every balance exactly', () => {
  const expenses = [
    { payer: 'A', amount: 5000, people: ['A', 'B', 'C', 'D'] },
    { payer: 'B', amount: 2500, people: ['B', 'C'] },
    { payer: 'C', amount: 1000, people: ['A', 'B', 'C'] },
    { payer: 'D', amount: 77, people: ['A', 'D'] },
  ];
  const balances = new Map();
  for (const { payer, amount, people } of expenses) {
    const share = Math.floor(amount / people.length);
    let rest = amount % people.length;
    for (const person of people) {
      const cents = share + (rest > 0 ? 1 : 0);
      if (rest > 0) rest -= 1;
      balances.set(person, (balances.get(person) || 0) - cents);
    }
    balances.set(payer, (balances.get(payer) || 0) + amount);
  }
  for (const { from, to, amount } of settle(expenses)) {
    balances.set(from, balances.get(from) + amount);
    balances.set(to, balances.get(to) - amount);
  }
  for (const [name, cents] of balances) {
    assert.equal(cents, 0, `${name} is settled`);
  }
});

test('a zero amount moves nothing', () => {
  assert.deepEqual(settle([{ payer: 'A', amount: 0, people: ['B'] }]), []);
});

test('bad input throws', () => {
  assert.throws(() => settle(null), TypeError);
  assert.throws(() => settle({}), TypeError);
  assert.throws(() => settle([null]), TypeError);
  assert.throws(() => settle([{ amount: 100, people: ['B'] }]), TypeError);
  assert.throws(() => settle([{ payer: '', amount: 100, people: ['B'] }]), TypeError);
  assert.throws(() => settle([{ payer: 'A', amount: -1, people: ['B'] }]), TypeError);
  assert.throws(() => settle([{ payer: 'A', amount: 10.5, people: ['B'] }]), TypeError);
  assert.throws(() => settle([{ payer: 'A', amount: '100', people: ['B'] }]), TypeError);
  assert.throws(() => settle([{ payer: 'A', amount: 100, people: [] }]), TypeError);
  assert.throws(() => settle([{ payer: 'A', amount: 100, people: 'B' }]), TypeError);
  assert.throws(() => settle([{ payer: 'A', amount: 100, people: [''] }]), TypeError);
});

test('the fewest payments, where greedy matching is not enough', () => {
  // A owes 4, B owes 3, C owes 3; D is owed 6, E is owed 4.
  const payments = settle([
    { payer: 'D', amount: 4, people: ['A'] },
    { payer: 'E', amount: 3, people: ['B'] },
    { payer: 'E', amount: 1, people: ['C'] },
    { payer: 'D', amount: 2, people: ['C'] },
  ]);
  // Greedy matching needs 4 payments; 3 settle everything.
  assert.equal(payments.length, 3);
  samePayments(payments, [
    { from: 'A', to: 'E', amount: 4 },
    { from: 'B', to: 'D', amount: 3 },
    { from: 'C', to: 'D', amount: 3 },
  ]);
});
