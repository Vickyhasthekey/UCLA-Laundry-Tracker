// Prints a new VAPID key pair as JSON ({ publicKey, privateKey }, base64url). infra/reporting.py
// runs this once and stores the result in the stack's VAPID secret; the keys are never printed there.
import webpush from 'web-push';
process.stdout.write(JSON.stringify(webpush.generateVAPIDKeys()));
