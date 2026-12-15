

  // Stores active timer references: auctionId -> timeoutId
  const activeTimers = new Map();
  // Stores scheduled start timer references: auctionId -> timeoutId
  const scheduledStartTimers = new Map();

  /**
   * Schedule a callback to fire at a specific time for a given auction.
   * If a timer already exists for this auction, it is cleared first
   * (idempotent — safe to call multiple times).
   */
  function scheduleAuction(auctionId, endDate, callback) {
    // Cancel any existing timer for this auction
    cancelAuction(auctionId);

    const delay = new Date(endDate).getTime() - Date.now();
    const safeDelay = Math.max(delay, 0); // If past due, fire immediately

    const timerId = setTimeout(async () => {
      activeTimers.delete(auctionId);
      try {
        await callback(auctionId);
      } catch (err) {
        console.error(`[Scheduler] Error resolving auction ${auctionId}:`, err);
      }
    }, safeDelay);

    activeTimers.set(auctionId, timerId);

  }

  /**
   * Cancel a scheduled timer for an auction (e.g., when canceled by seller).
   */
  function cancelAuction(auctionId) {
    if (activeTimers.has(auctionId)) {
      clearTimeout(activeTimers.get(auctionId));
      activeTimers.delete(auctionId);

    }
  }

  /**
   * Returns the number of currently scheduled timers (useful for debugging).
   */
  function getActiveTimerCount() {
    return activeTimers.size;
  }

  function scheduleStart(auctionId, startDate, callback) {
    cancelScheduledStart(auctionId);

    const delay = new Date(startDate).getTime() - Date.now();
    const safeDelay = Math.max(delay, 0);

    const timerId = setTimeout(async () => {
      scheduledStartTimers.delete(auctionId);
      try {
        await callback(auctionId);
      } catch (err) {
        console.error(`[Scheduler] Error activating scheduled auction ${auctionId}:`, err);
      }
    }, safeDelay);

    scheduledStartTimers.set(auctionId, timerId);
  }

  function cancelScheduledStart(auctionId) {
    if (scheduledStartTimers.has(auctionId)) {
      clearTimeout(scheduledStartTimers.get(auctionId));
      scheduledStartTimers.delete(auctionId);
    }
  }

  function scheduleEscrowRelease(auctionId, autoReleaseAt, callback) {
    return scheduleAuction(`escrow-${auctionId}`, autoReleaseAt, () => callback(auctionId));
  }

  function cancelEscrowRelease(auctionId) {
    return cancelAuction(`escrow-${auctionId}`);
  }

  module.exports = {
    scheduleAuction,
    cancelAuction,
    scheduleStart,
    cancelScheduledStart,
    scheduleEscrowRelease,
    cancelEscrowRelease,
    getActiveTimerCount,
  };
