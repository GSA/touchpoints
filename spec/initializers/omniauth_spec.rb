# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Login.gov OIDC session reset' do
  let(:session) { ActionController::TestSession.new(user_return_to: '/admin/forms') }
  let(:strategy) do
    # Keep this standalone strategy independent of Devise's global path prefix.
    OmniAuth::Strategies::LoginDotGov.new(
      ->(_env) { [200, {}, []] },
      name: :login_dot_gov,
      request_path: '/auth/login_dot_gov',
      callback_path: '/auth/login_dot_gov/callback',
    )
  end
  let(:env) { Rack::MockRequest.env_for('/auth/login_dot_gov', method: 'POST').merge('rack.session' => session) }
  let(:client) do
    instance_double(
      OmniAuth::LoginDotGov::Client,
      idp_configuration: instance_double(
        OmniAuth::LoginDotGov::IdpConfiguration,
        authorization_endpoint: 'https://idp.example.test/openid_connect/authorize',
      ),
      client_id: 'test-client',
      redirect_uri: 'https://app.example.test/auth/login_dot_gov/callback',
      scope: 'openid email',
      ial: 1,
      aal: nil,
      locale: 'en',
    )
  end

  before do
    allow(strategy).to receive(:client).and_return(client)
  end

  def start_sign_in
    # Exercise the real request dispatch and hook; mock only the CSRF validation
    # boundary, which has separate coverage in omniauth-rails_csrf_protection.
    expect(OmniAuth.config.request_validation_phase).to receive(:call).with(env)
    status, headers, = strategy.call!(env)
    expect(status).to eq(302)
    URI.decode_www_form(URI.parse(headers.fetch('location')).query).to_h
  end

  it 'serializes fresh OIDC digests without losing unrelated session data' do
    params = start_sign_in

    stored_session = JSON.parse(ActiveSupport::JSON.encode(session.to_hash))
    expect(stored_session.fetch('oidc')).to eq(
      'state_digest' => OpenSSL::Digest::SHA256.base64digest(params.fetch('state')),
      'nonce_digest' => OpenSSL::Digest::SHA256.base64digest(params.fetch('nonce')),
    )
    expect(stored_session.fetch('user_return_to')).to eq('/admin/forms')
  end

  it 'replaces stale string-keyed digests after a JSON cookie round-trip' do
    first_params = start_sign_in
    reloaded_session = JSON.parse(ActiveSupport::JSON.encode(session.to_hash))
    session.clear
    session.update(reloaded_session)
    expect(session[:oidc].keys).to contain_exactly('state_digest', 'nonce_digest')
    second_params = start_sign_in

    stored_session = JSON.parse(ActiveSupport::JSON.encode(session.to_hash))
    expect(second_params.fetch('state')).not_to eq(first_params.fetch('state'))
    expect(second_params.fetch('nonce')).not_to eq(first_params.fetch('nonce'))
    expect(stored_session.fetch('oidc')).to eq(
      'state_digest' => OpenSSL::Digest::SHA256.base64digest(second_params.fetch('state')),
      'nonce_digest' => OpenSSL::Digest::SHA256.base64digest(second_params.fetch('nonce')),
    )
  end

  it 'does not clear OIDC digests on the callback path' do
    session['oidc'] = { 'state_digest' => 'existing-state', 'nonce_digest' => 'existing-nonce' }
    callback_env = Rack::MockRequest.env_for('/auth/login_dot_gov/callback').merge('rack.session' => session)

    expect(OmniAuth.config.before_request_phase).not_to receive(:call)
    expect(strategy).to receive(:callback_phase).and_return([200, {}, []])
    strategy.call!(callback_env)

    expect(session['oidc']).to eq('state_digest' => 'existing-state', 'nonce_digest' => 'existing-nonce')
  end

  it 'leaves OIDC data untouched for other providers' do
    session['oidc'] = { 'state_digest' => 'existing-state' }
    env['omniauth.strategy'] = OmniAuth::Strategies::GitHub.new(->(_env) { [200, {}, []] })

    OmniAuth.config.before_request_phase.call(env)

    expect(session['oidc']).to eq('state_digest' => 'existing-state')
  end
end
