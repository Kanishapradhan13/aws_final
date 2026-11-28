import { createHandler, parseDomains } from '../src/signup/index.mjs';
import { silentLogger } from './helpers.mjs';

const run = (email, env = {}, triggerSource = 'PreSignUp_SignUp') => {
  const event = { triggerSource, request: { userAttributes: { email } } };
  return createHandler({ env, logger: silentLogger })(event);
};

test.each([
  'student@rub.edu.bt',
  '02230283.cst@rub.edu.bt',
  'Student.Name@RUB.EDU.BT',
  'a+tag@Rub.Edu.Bt',
])('accepts %s and returns the event', async (email) => {
  await expect(run(email)).resolves.toMatchObject({ request: { userAttributes: { email } } });
});

test.each([
  'student@gmail.com',
  'student@cst.edu.bt',
  'student@cst.rub.edu.bt',
  'student@rub.edu.bt.evil.com',
  'student@evilrub.edu.bt',
  'student@rub.edu.bt.',
  'student@gmail.com@rub.edu.bt',
  '@rub.edu.bt',
  'rub.edu.bt',
  ' student@rub.edu.bt',
  'student@rub.edu.bt ',
  'stu dent@rub.edu.bt',
  'student@rub.edu.bt\n',
  'studеnt@rub.edu.bt',
  'student@ruｂ.edu.bt',
  '',
  undefined,
  42,
])('rejects %j', async (email) => {
  await expect(run(email)).rejects.toThrow('college email address ending in @rub.edu.bt');
});

test('lets admin created users through whatever their address', async () => {
  await expect(run('chef@gmail.com', {}, 'PreSignUp_AdminCreateUser')).resolves.toBeDefined();
});

test('checks external provider sign ups too', async () => {
  await expect(run('x@gmail.com', {}, 'PreSignUp_ExternalProvider')).rejects.toThrow();
});

test('rejects an event with no attributes', async () => {
  const handler = createHandler({ env: {}, logger: silentLogger });
  await expect(handler({ triggerSource: 'PreSignUp_SignUp' })).rejects.toThrow('college email');
});

test('reads a comma separated list from ALLOWED_EMAIL_DOMAINS', async () => {
  const env = { ALLOWED_EMAIL_DOMAINS: ' RUB.edu.bt , @staff.example.bt,, ' };
  await expect(run('a@staff.example.bt', env)).resolves.toBeDefined();
  await expect(run('a@rub.edu.bt', env)).resolves.toBeDefined();
  await expect(run('a@gmail.com', env)).rejects.toThrow('@rub.edu.bt or @staff.example.bt');
});

test('defaults to rub.edu.bt and rejects everyone when the list is blank', async () => {
  expect(parseDomains(undefined)).toEqual(['rub.edu.bt']);
  expect(parseDomains('')).toEqual(['rub.edu.bt']);
  await expect(run('a@rub.edu.bt', { ALLOWED_EMAIL_DOMAINS: ' , ' })).rejects.toThrow();
});
