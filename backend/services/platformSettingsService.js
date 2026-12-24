import PlatformSettings from '../models/PlatformSettings.js';

class PlatformSettingsService {
  static cachedSettings = null;
  static lastFetchTime = 0;
  static CACHE_TTL_MS = 60000; // 1 minute cache

  static async getSettings() {
    const now = Date.now();
    if (this.cachedSettings && (now - this.lastFetchTime < this.CACHE_TTL_MS)) {
      return this.cachedSettings;
    }

    let settings = await PlatformSettings.findOne({ key: 'DEFAULT_SETTINGS' });
    if (!settings) {
      try {
        settings = await PlatformSettings.create({ key: 'DEFAULT_SETTINGS' });
      } catch (err) {
        if (err.code === 11000) {
          settings = await PlatformSettings.findOne({ key: 'DEFAULT_SETTINGS' });
        } 
        // Because key has unique: true, MongoDB lets the first request succeed and rejects the second one with duplicate key error 11000
        else {
          throw err;
        }
      }
    }

    this.cachedSettings = settings;
    this.lastFetchTime = now;
    return settings;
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
      { new: true, upsert: true }
    );
    this.invalidateCache();
    return settings;
  }
}

export default PlatformSettingsService;
