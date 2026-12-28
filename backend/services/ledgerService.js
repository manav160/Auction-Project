import Transaction from '../models/Transaction.js';
import LedgerEntry from '../models/LedgerEntry.js';

class LedgerService {
  /**
   * Record a zero-sum transaction in the ledger.
   * Must run inside an active Mongoose transaction session.
   * 
   * @param {Object} txData - Parent Transaction details
   * @param {Array} entries - Array of LedgerEntry inputs
   * @param {Object} session - Required mongoose ClientSession
   */
  static async recordTransaction(txData, entries, session) {
    if (!session) {
      throw new Error('Ledger transactions require an active MongoDB session.');
    }

    if (!Array.isArray(entries) || entries.length < 2) {
      throw new Error('A double-entry transaction must contain at least two entries.');
    }

    // Verify zero-sum invariant: total credits must equal total debits
    let balanceCheck = 0;
    const normalizedEntries = [];
    for (const entry of entries) {
      const amt = Number(entry.amount);
      if (!Number.isFinite(amt) || amt < 0.01) {
        throw new Error('Ledger entry amount must be a finite number of at least 0.01.');
      }
      if (entry.type === 'CREDIT') {
        balanceCheck += amt;
      } else if (entry.type === 'DEBIT') {
        balanceCheck -= amt;
      } else {
        throw new Error('Invalid ledger entry type. Must be CREDIT or DEBIT.');
      }
      normalizedEntries.push({
        walletId: entry.walletId,
        type: entry.type,
        balanceType: entry.balanceType,
        amount: amt
      });
    }

    // Check for floating-point inaccuracies
    if (Math.abs(balanceCheck) > 0.0001) {
      throw new Error(`Double-entry validation failed. The transaction is not zero-sum (variance: ${balanceCheck}).`);
    }

    // 1. Create Transaction (Journal Entry)
    const [tx] = await Transaction.create([txData], { session, ordered: true });

    // 2. Prepare Ledger Entries with validated numeric amounts
    const entriesToCreate = normalizedEntries.map(entry => ({
      ...entry,
      transactionId: tx._id
    }));

    // 3. Batch insert ledger entries
    await LedgerEntry.create(entriesToCreate, { session, ordered: true });

    return tx;
  }
}

export default LedgerService;
