import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createJWT,
  verifyJWT,
  createFileDownloadToken,
  verifyFileDownloadToken,
  createSendAccessToken,
  verifySendAccessToken,
  createSendFileUploadToken,
  verifyAttachmentUploadToken,
} from '../src/utils/jwt';

const secret = 'jwt-token-type-test-secret-of-32-plus-bytes';

test('each token verifies only as its own type', async () => {
  const access = await createJWT({ sub: 'user-1', email: 'a@example.test', name: null, sstamp: 'stamp' }, secret);
  const file = await createFileDownloadToken('cipher-1', 'att-1', secret);
  const send = await createSendAccessToken('send-1', secret);
  const sendUpload = await createSendFileUploadToken('user-1', 'send-1', 'file-1', secret);

  assert.equal((await verifyJWT(access, secret))?.sub, 'user-1');
  assert.equal((await verifyFileDownloadToken(file, secret))?.cipherId, 'cipher-1');
  assert.equal((await verifySendAccessToken(send, secret))?.sub, 'send-1');

  assert.equal(await verifyJWT(send, secret), null);
  assert.equal(await verifyJWT(file, secret), null);
  assert.equal(await verifySendAccessToken(access, secret), null);
  assert.equal(await verifyAttachmentUploadToken(sendUpload, secret), null);
  assert.equal(await verifyJWT(access, `${secret}-other`), null);
});
