import PlatformSettings from '../models/PlatformSettings.js';

class PlatformSettingsService {
  static DEFAULT_SETTINGS = {
    key: 'DEFAULT_SETTINGS',
    nonShipmentPenaltyMultiplier: 2
  };

  static cachedSettings = null;
  static lastFetchTime = 0;
  static CACHE_TTL_MS = 60000; // 1 minute cache

  static _freezeSettings(doc) {
    if (!doc) return doc;
    const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    if (plain.featureFlags) Object.freeze(plain.featureFlags);
    return Object.freeze(plain);
  }
// ou're right that Mongoose's findOneAndUpdate skips your schema rules (min, max, etc.)
//  by default. The good news is you don't need to write manual if checks before the update—you just
//   pass { runValidators: true } right inside the findOneAndUpdate options, and Mongoose automatically 
//   runs all the validation rules you already defined in PlatformSettings.j


  static async getSettings() {
    const now = Date.now();
    if (this.cachedSettings && (now - this.lastFetchTime < this.CACHE_TTL_MS)) {
      return this.cachedSettings;
    }

    let settings = await PlatformSettings.findOne({ key: 'DEFAULT_SETTINGS' }).lean();
    if (!settings) {
      try {
        settings = await PlatformSettings.create(this.DEFAULT_SETTINGS);
      } catch (err) {
        if (err.code === 11000) {
          settings = await PlatformSettings.findOne({ key: 'DEFAULT_SETTINGS' }).lean();
        } 
        // Because key has unique: true, MongoDB lets the first request succeed and rejects the second one with duplicate key error 11000
        else {
          throw err;
        }
      }
    }

    const frozen = this._freezeSettings(settings);
    this.cachedSettings = frozen;
    this.lastFetchTime = now;
    return frozen;
  }

  static invalidateCache() {
    this.cachedSettings = null;
    this.lastFetchTime = 0;
  }
// Clears the saved memory copy so the very next getSettings() call is forced to go back to MongoDB for fresh values.

  static async updateSettings(updates) {
    const settings = await PlatformSettings.findOneAndUpdate(
      { key: 'DEFAULT_SETTINGS' },
      { $set: updates },
      { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
// 2. Read-only cache (Object.freeze)
// You're right that locking the cached object to read-only stops accidental edits.
//  Just keep clear who you're protecting against: it's not an outside user hacking your API,
//   it's other parts of your own backend code (like a bug in a controller or service) accidentally
//    changing settings.premiumListingFee = 0 in server memory and silently corrupting the shared
//     cache for every other request for the next 60 seconds.

    this.invalidateCache();
    return this._freezeSettings(settings);
  }
}

export default PlatformSettingsService;
