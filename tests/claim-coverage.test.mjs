// node --test tests/claim-coverage.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGranularMetrics } from '../src/lib/metrics-computation.ts';

const section = { id: 's', title: 'Obesity', level: 2, citations: [], content: 'Agonists reduce weight through satiety hormones in the hypothalamus.' };
const article = { id: 'a', title: 'A', sections: [section] };
const groups = [{ groupId: 'g', groupTitle: 'Obesity', relevantSectionIds: ['s'],
  claims: [{ id: 'c', claimText: 'Agonists reduce weight through hormones but cause muscle atrophy' }] }];
const coverage = (added) => {
  const session = { finalContent: { s: section.content + added }, citationsAdded: [], editEvents: [], sectionTimes: {},
    tabBlurEvents: [], arbiterInteractions: [], startedAt: 0, totalEditTime: 1 };
  return computeGranularMetrics(session, article, article, groups);
};

test('unrelated text does not address a claim, though the section already shares its words', () => {
  const m = coverage(' Zebra stripes confuse biting insects.');
  assert.deepEqual([m.claimGroupsRelevant, m.claimGroupsAddressed], [1, 0]);
});
test('text that takes up the claim addresses it', () => {
  assert.equal(coverage(' Studies also report muscle atrophy.').claimGroupsAddressed, 1);
});
test('repeating one keyword is not enough', () => {
  assert.equal(coverage(' Atrophy, atrophy and atrophy.').claimGroupsAddressed, 0);
});
