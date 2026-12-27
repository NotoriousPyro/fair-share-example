// The calculation: who owes whom, in whole cents.

// Each expense is { payer, amount, people }:
// - payer: name of the one who paid
// - amount: what they paid, in whole cents (a non-negative integer)
// - people: names of those who share the cost, at least one
//
// The amount is shared equally by people. Cents that do not divide
// evenly go one each to the first people in the list, so nothing is lost.
//
// settle(expenses) returns payments [{ from, to, amount }], in cents,
// that settle everything with as few payments as possible.
// Throws a TypeError on bad input.

export function settle(expenses) {
  if (!Array.isArray(expenses)) {
    throw new TypeError('expenses must be an array');
  }

  const balances = new Map();
  const add = (name, cents) => {
    balances.set(name, (balances.get(name) || 0) + cents);
  };

  for (const expense of expenses) {
    const { payer, amount, people } = readExpense(expense);
    const share = Math.floor(amount / people.length);
    let rest = amount % people.length;
    for (const person of people) {
      let cents = share;
      if (rest > 0) {
        cents += 1;
        rest -= 1;
      }
      add(person, -cents);
    }
    add(payer, amount);
  }

  return fewestPayments(balances);
}

function readExpense(expense) {
  if (typeof expense !== 'object' || expense === null) {
    throw new TypeError('each expense must be an object { payer, amount, people }');
  }
  const { payer, amount, people } = expense;
  if (typeof payer !== 'string' || payer === '') {
    throw new TypeError('expense.payer must be a non-empty name');
  }
  if (!Number.isInteger(amount) || amount < 0) {
    throw new TypeError('expense.amount must be a non-negative integer (whole cents)');
  }
  if (!Array.isArray(people) || people.length === 0) {
    throw new TypeError('expense.people must be a list of at least one name');
  }
  for (const person of people) {
    if (typeof person !== 'string' || person === '') {
      throw new TypeError('each of expense.people must be a non-empty name');
    }
  }
  return { payer, amount, people };
}

// The fewest payments that settle the balances.
//
// People are partitioned into as many groups as possible whose balances
// sum to zero. A group of k people settles inside itself in k - 1
// payments, so the total is people - groups. That is minimal: every
// payment connects two people, so k people need at least k - 1 payments
// between them, and the balances of each connected group must sum to
// zero on their own.
//
// Finding the best partition is an exact search, exponential in the
// worst case, which is fine for the size of a trip.
function fewestPayments(balances) {
  const items = [];
  for (const [name, cents] of balances) {
    if (cents !== 0) items.push({ name, cents });
  }
  const memo = new Map();
  const payments = [];
  for (const group of zeroSumGroups(items, memo)) {
    payments.push(...settleGroup(group));
  }
  return payments;
}

// Split items (non-zero balances summing to zero) into as many zero-sum
// groups as possible. Smaller groups are tried first, so the result is
// deterministic.
function zeroSumGroups(items, memo) {
  if (items.length === 0) return [];
  const target = countGroups(items.map((item) => item.cents), memo);
  const first = items[0];
  const rest = items.slice(1);
  for (let size = 1; size <= rest.length; size += 1) {
    for (const indexes of combinations(rest.length, size)) {
      let sum = first.cents;
      for (const i of indexes) sum += rest[i].cents;
      if (sum !== 0) continue;
      const chosen = new Set(indexes);
      const remainder = rest.filter((_, i) => !chosen.has(i));
      if (1 + countGroups(remainder.map((item) => item.cents), memo) === target) {
        const group = [first, ...indexes.map((i) => rest[i])];
        return [group, ...zeroSumGroups(remainder, memo)];
      }
    }
  }
  return [items];
}

// The most zero-sum groups a list of balances (summing to zero) can be
// partitioned into. Memoized on the multiset of amounts.
function countGroups(amounts, memo) {
  const cents = [...amounts].sort((a, b) => a - b);
  const key = cents.join(',');
  if (memo.has(key)) return memo.get(key);
  const n = cents.length;
  let best = n === 0 ? 0 : 1;
  const upper = Math.floor(n / 2);
  // Groups containing cents[0], smallest first. A group of size s leaves
  // n - s people, hence at most floor((n - s) / 2) further groups; once
  // that bound stops beating best, larger groups cannot either.
  for (let size = 2; size <= n && best < upper; size += 1) {
    if (1 + Math.floor((n - size) / 2) <= best) break;
    for (const indexes of combinations(n - 1, size - 1)) {
      let sum = cents[0];
      for (const i of indexes) sum += cents[i + 1];
      if (sum !== 0) continue;
      const chosen = new Set(indexes);
      const remainder = cents.slice(1).filter((_, i) => !chosen.has(i));
      best = Math.max(best, 1 + countGroups(remainder, memo));
      if (best === upper) break;
    }
  }
  memo.set(key, best);
  return best;
}

// All ways to choose k indexes out of n, in lexicographic order.
function* combinations(n, k) {
  const indexes = Array.from({ length: k }, (_, i) => i);
  while (true) {
    yield [...indexes];
    let i = k - 1;
    while (i >= 0 && indexes[i] === n - k + i) i -= 1;
    if (i < 0) return;
    indexes[i] += 1;
    for (let j = i + 1; j < k; j += 1) indexes[j] = indexes[j - 1] + 1;
  }
}

// Settle one zero-sum group by greedy matching: k people, k - 1 payments.
function settleGroup(group) {
  const debtors = [];
  const creditors = [];
  for (const { name, cents } of group) {
    if (cents < 0) debtors.push({ name, cents: -cents });
    else creditors.push({ name, cents });
  }
  debtors.sort((a, b) => b.cents - a.cents);
  creditors.sort((a, b) => b.cents - a.cents);
  const payments = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].cents, creditors[j].cents);
    payments.push({ from: debtors[i].name, to: creditors[j].name, amount });
    debtors[i].cents -= amount;
    creditors[j].cents -= amount;
    if (debtors[i].cents === 0) i += 1;
    if (creditors[j].cents === 0) j += 1;
  }
  return payments;
}
