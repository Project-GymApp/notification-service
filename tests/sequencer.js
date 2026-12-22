const Sequencer = require('@jest/test-sequencer').default;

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
