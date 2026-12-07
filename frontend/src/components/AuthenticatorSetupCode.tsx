import { QRCodeSVG } from 'qrcode.react'
import type { AuthenticatorSetup } from '../auth/mfaService'

export default function AuthenticatorSetupCode({ setup }: { setup: AuthenticatorSetup }) {
  return (
    <>
      <div className="mfa-setup-grid">
        <div className="mfa-qr">
          <QRCodeSVG value={setup.setupUri} size={200} level="M" marginSize={4}
            bgColor="#ffffff" fgColor="#111111" title="Scan to add BuzzHub to your authenticator" />
        </div>
        <ol>
          <li>Open your authenticator app and choose to add an account.</li>
          <li>Scan this QR code or enter the manual setup key below.</li>
          <li>Enter the six-digit code shown for BuzzHub.</li>
        </ol>
      </div>
      <div className="mfa-manual-key">
        <strong>Manual setup key</strong>
        <code aria-label="Manual authenticator setup key">{setup.sharedSecret}</code>
        <p>Choose a time-based account. Keep this key private; do not send it to anyone.</p>
      </div>
    </>
  )
}
