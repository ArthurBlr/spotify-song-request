// The requests made to an S3-compatible storage, and their signature: `npm test`.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { authorization, bucket, StorageError } from '../lib/s3.js';

const SETTINGS = { endpoint: 'https://s3.example.org', bucket: 'salle-de-test', keyId: 'KEYID', secret: 'a secret nobody must read', region: 'auto' };

test('a request is signed as the examples of the AWS documentation are', () => {
  // https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
  const keys = { keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', at: new Date('2013-05-24T00:00:00Z') };
  const host = 'examplebucket.s3.amazonaws.com';
  const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const welcome = '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072';
  const signed = (request) => authorization({ ...keys, ...request });

  assert.equal(
    signed({
      method: 'GET',
      url: new URL(`https://${host}/test.txt`),
      payloadHash: empty,
      headers: { host, range: 'bytes=0-9', 'x-amz-content-sha256': empty, 'x-amz-date': '20130524T000000Z' },
    }),
    'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
  );
  // A name with a character to encode, and a body.
  assert.match(
    signed({
      method: 'PUT',
      url: new URL(`https://${host}/test%24file.text`),
      payloadHash: welcome,
      headers: { host, date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-content-sha256': welcome, 'x-amz-date': '20130524T000000Z', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    }),
    /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/,
  );
  // A query, sorted by name.
  assert.match(
    signed({
      method: 'GET',
      url: new URL(`https://${host}/?prefix=J&max-keys=2`),
      payloadHash: empty,
      headers: { host, 'x-amz-content-sha256': empty, 'x-amz-date': '20130524T000000Z' },
    }),
    /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/,
  );
});

test('a file is put, read, listed and deleted in the bucket, each request signed with its date and its body', async () => {
  const calls = [];
  const answers = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), ...init });
    return answers.shift()();
  };
  const files = bucket(SETTINGS, { fetch, now: () => new Date('2026-12-14T03:00:00.123Z') });

  answers.push(() => new Response(null, { status: 200 }));
  await files.put('salle/a b.json.gz', Buffer.from('abc'), 'application/gzip');
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].url, 'https://s3.example.org/salle-de-test/salle/a%20b.json.gz');
  assert.deepEqual(Object.keys(calls[0].headers).sort(), ['authorization', 'content-type', 'x-amz-content-sha256', 'x-amz-date']);
  assert.equal(calls[0].headers['x-amz-date'], '20261214T030000Z');
  assert.equal(calls[0].headers['x-amz-content-sha256'], 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.match(
    calls[0].headers.authorization,
    /^AWS4-HMAC-SHA256 Credential=KEYID\/20261214\/auto\/s3\/aws4_request,SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date,Signature=[0-9a-f]{64}$/,
  );

  answers.push(() => new Response(Buffer.from('abc')));
  assert.deepEqual(await files.get('salle/a b.json.gz'), Buffer.from('abc'));
  answers.push(() => new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 }));
  assert.equal(await files.get('salle/rien'), null);

  answers.push(
    () =>
      new Response(
        '<?xml version="1.0"?><ListBucketResult><Name>salle-de-test</Name>' +
          '<Contents><Key>salle/b.json.gz</Key><Size>20</Size></Contents>' +
          '<Contents><Key>salle/a &amp; b.json.gz</Key><LastModified>2026-12-14T03:00:00Z</LastModified><Size>3</Size></Contents>' +
          '</ListBucketResult>',
      ),
  );
  assert.deepEqual(await files.list('salle/'), [
    { file: 'salle/a & b.json.gz', size: 3 },
    { file: 'salle/b.json.gz', size: 20 },
  ]);
  assert.equal(calls[3].url, 'https://s3.example.org/salle-de-test?list-type=2&prefix=salle%2F');

  answers.push(() => new Response(null, { status: 204 }));
  await files.remove('salle/b.json.gz');
  assert.equal(calls[4].method, 'DELETE');
  // One that is not there is gone already.
  answers.push(() => new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 }));
  await files.remove('salle/b.json.gz');
});

test('a storage that refuses or does not answer says so, without the keys', async () => {
  const refusing = bucket(SETTINGS, {
    fetch: async () => new Response('<Error><Code>SignatureDoesNotMatch</Code><Message>… KEYID …</Message></Error>', { status: 403 }),
  });
  for (const call of [() => refusing.put('a', Buffer.from('a')), () => refusing.get('a'), () => refusing.list(), () => refusing.remove('a')]) {
    await assert.rejects(call, (err) => {
      assert.ok(err instanceof StorageError);
      assert.equal(err.message, 'le stockage refuse (HTTP 403, SignatureDoesNotMatch)');
      assert.equal(err.status, 403);
      return true;
    });
  }
  const away = bucket(SETTINGS, {
    fetch: async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    },
  });
  await assert.rejects(() => away.list(), { name: 'StorageError', message: 'le stockage ne répond pas (ECONNREFUSED)' });
});
