const mongoose = require('mongoose');

const isRetryableTransactionError = (error) => {
  if (!error) return false;
  if (typeof error.hasErrorLabel === 'function' && error.hasErrorLabel('TransientTransactionError')) {
    return true;
  }
  if (Array.isArray(error.errorLabels) && error.errorLabels.includes('TransientTransactionError')) {
    return true;
  }
  if (error.code === 112 || error.codeName === 'WriteConflict') {
    return true;
  }
  return Boolean(error.message && error.message.includes('WriteConflict'));
};

/**
 * Executes a callback within a managed MongoDB transaction session.
 * Automatically retries on TransientTransactionError / WriteConflict with exponential backoff.
 */
const withTransaction = async (callback, maxRetries = 5) => {
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const result = await callback(session);
      await session.commitTransaction();
      return result;
    } catch (error) {
      await session.abortTransaction();
      lastError = error;

      if (!isRetryableTransactionError(error) || attempt === maxRetries) {
        throw error;
      }

      const delay = Math.min(50 * Math.pow(2, attempt), 500) + Math.random() * 50;
      await new Promise((resolve) => setTimeout(resolve, delay));
    } finally {
      session.endSession();
    }
  }

  throw lastError;
};

module.exports = { withTransaction };
