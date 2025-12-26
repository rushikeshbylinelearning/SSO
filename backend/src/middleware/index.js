// Universal SSO Middleware Package
// This package provides automatic SSO integration for applications

const { UniversalSSO, createSSO, createSSOWithConfig } = require('./universalSSO');
const { SSOProvider } = require('./ssoProvider');
const { SSOErrorHandler, createSSOErrorHandler } = require('./ssoErrorHandler');

// Export all SSO components
module.exports = {
  // Universal SSO (recommended for new integrations)
  UniversalSSO,
  createSSO,
  createSSOWithConfig,
  
  // Legacy SSO Provider (for backward compatibility)
  SSOProvider,
  
  // Error handling
  SSOErrorHandler,
  createSSOErrorHandler,
  
  // Quick setup functions
  setupSSO: (options = {}) => {
    const sso = createSSO(options);
    const errorHandler = createSSOErrorHandler(sso);
    return { sso, errorHandler };
  },
  
  setupSSOWithConfig: async (configPath = './sso.config.json') => {
    const sso = await createSSOWithConfig(configPath);
    const errorHandler = createSSOErrorHandler(sso);
    return { sso, errorHandler };
  }
};
