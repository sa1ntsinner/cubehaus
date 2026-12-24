/**
 * An answer taken back and not given again is a setting of its own by its attempt, "1", so
 * the backup and every device have it. The attempt stays stored; nothing counts it.
 */
export const UNDONE = "trainer.undone.";

/** For a WHERE over `trainer_attempt`: the attempts that count. */
export const counted = `id NOT IN (SELECT substr(key, ${UNDONE.length + 1}) FROM setting
              WHERE key >= '${UNDONE}' AND key < 'trainer.undone/' AND value = '1')`;
