// Prints a strong random key for GAME_API_KEY.
import crypto from 'node:crypto';
console.log(crypto.randomBytes(32).toString('base64url'));
