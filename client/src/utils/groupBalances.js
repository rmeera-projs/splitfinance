// Where you stand in each group, from GET /users/me/balances: a Map of group
// id to signed cents (positive: you're owed, negative: you owe).
//
// Only adds up what the server already worked out per person and per group.
// It isn't a second definition of who owes whom, so a group's card can't
// disagree with the group's own page. A group missing from the map is settled.
export function netByGroup(balances) {
  const totals = new Map();
  for (const person of balances.people) {
    for (const group of person.groups) {
      totals.set(group.id, (totals.get(group.id) || 0) + group.amount);
    }
  }
  return totals;
}
