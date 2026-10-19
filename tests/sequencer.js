const Sequencer = require('@jest/test-sequencer').default;

/**
 * Runs tests/retention first.
 *
 * The retention suite proves that no address, capability or rendered body
 * survives a delivery (spec FR-034). If a suite is ever allowed to fail while
 * work continues, it must not be that one - so it is reported first, where it
 * cannot be lost in the scroll.
 */
class RetentionFirstSequencer extends Sequencer {
  sort(tests) {
    const copy = Array.from(tests);
    return copy.sort((a, b) => {
      const ar = a.path.includes('retention') ? 0 : 1;
      const br = b.path.includes('retention') ? 0 : 1;
      return ar - br || a.path.localeCompare(b.path);
    });
  }
}

module.exports = RetentionFirstSequencer;
