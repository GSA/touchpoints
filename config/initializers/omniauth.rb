# frozen_string_literal: true

# LOGIN_GOV_PRIVATE_KEY expects the .pem in a certain format
# For the .pem (private key):
#
# pem_string = File.open("your-filepath.pem", "r").read
# use the value `pem_string`

# Example:
# export LOGIN_GOV_PRIVATE_KEY="#{pem_string}"
#
# Of note: .gsub() is used below for the `private_key`,
# to decode the line breaks properly

return if ENV['LOGIN_GOV_CLIENT_ID'].blank?

Rails.configuration.x.omniauth.providers << :login_dot_gov

Rails.application.config.middleware.use OmniAuth::Builder do
  provider :login_dot_gov, {
    scope: "email openid all_emails",
    name: :login_dot_gov,
    client_id: ENV.fetch('LOGIN_GOV_CLIENT_ID'),
    idp_base_url: ENV.fetch('LOGIN_GOV_IDP_BASE_URL'),
    ial: 1,
    private_key: Rails.env.test? ? 'dummy_key' : OpenSSL::PKey::RSA.new(ENV.fetch('LOGIN_GOV_PRIVATE_KEY').gsub('\\n', "\n")),
    redirect_uri: ENV.fetch('LOGIN_GOV_REDIRECT_URI'),
  }
end
OmniAuth.config.allowed_request_methods = %i[post]

# The Login.gov gem writes symbol keys, but JSON session cookies reload string keys.
# Start each new sign-in with fresh OIDC data to avoid duplicate JSON keys on retries.
# Upstream issue: https://github.com/18F/omniauth_login_dot_gov/issues/52
# This hook runs after request validation and does not run during callbacks.
OmniAuth.config.before_request_phase = lambda do |env|
  env['rack.session'].delete('oidc') if env['omniauth.strategy'].name.to_s == 'login_dot_gov'
end
