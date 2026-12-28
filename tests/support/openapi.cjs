// 按随包 OpenAPI 的请求、响应 schema 核对联调用例，避免文档和接口实现各自漂移。
const assert = require('node:assert/strict');
const Ajv = require('ajv');
const spec = require('../../docs/openapi.json');

function createCheck() {
  assert.deepEqual(
    Object.keys(spec.paths).sort(),
    ['match', 'render', 'status', 'submit'].map((action) => '/printerApi:' + action),
  );
  const seen = new Set();
  const validators = new Map();
  const ajv = new Ajv({ nullable: true, allErrors: true });
  ajv.addFormat('byte', (value) => Buffer.from(value, 'base64').toString('base64') === value);
  function validate(specName, schema, value) {
    if (!validators.has(specName)) {
      validators.set(specName, ajv.compile({ ...schema, components: spec.components }));
    }
    const check = validators.get(specName);
    if (!check(value)) throw new Error(specName + ' ' + ajv.errorsText(check.errors));
  }
  for (const [path, { post }] of Object.entries(spec.paths)) {
    assert.deepEqual(post.security, [{ PlatformToken: [] }]);
    const request = post.requestBody.content['application/json'];
    for (const example of Object.values(request.examples || {})) {
      validate(path + ' request', request.schema, example.value);
    }
  }
  return {
    check(path, body, response) {
      const { post } = spec.paths['/' + path];
      assert.equal(response.status, 200, path + ' ' + response.status + ' ' + JSON.stringify(response.body.errors));
      validate('/' + path + ' request', post.requestBody.content['application/json'].schema, body);
      validate('/' + path + ' response', post.responses['200'].content['application/json'].schema, response.body);
      seen.add('/' + path);
      return response.body.data;
    },
    done() {
      assert.deepEqual([...seen].sort(), Object.keys(spec.paths).sort());
    },
  };
}

module.exports = { createCheck };
