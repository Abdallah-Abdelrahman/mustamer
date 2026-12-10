// A free Apple ID can't sign the push entitlement that expo-notifications adds (spec D15).
// Keep this plugin listed BEFORE expo-notifications in app.json: mods run in reverse order.
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = function withoutPushEntitlement(config) {
  return withEntitlementsPlist(config, (cfg) => {
    delete cfg.modResults['aps-environment'];
    return cfg;
  });
};
