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

  const debtors = [];
  const creditors = [];
  for (const [name, cents] of balances) {
    if (cents < 0) debtors.push({ name, cents: -cents });
    else if (cents > 0) creditors.push({ name, cents });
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
