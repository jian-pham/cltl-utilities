// Turns the output of the skills into a short message for the user.
const KNOWN = [
  [/VPN server rejected/, 'VPN từ chối đăng nhập. Kiểm tra user, mật khẩu, khóa 2FA và cách ghép mật khẩu.', true],
  [/OpenVPN Connect not found/, 'Máy chưa cài OpenVPN Connect.'],
  [/VPN did not connect/, 'Chờ 45 giây vẫn chưa kết nối được. Xem cửa sổ OpenVPN Connect.'],
  [/Password rejected/, 'Sai user hoặc mật khẩu. Đừng thử nhiều lần, có thể bị khóa tài khoản.', true],
  [/OTP rejected/, 'Mật khẩu đúng nhưng khóa 2FA sai, hoặc giờ máy tính bị lệch.', true],
  [/^(.*: )?Missing \w+/m, 'Còn thiếu thông tin đăng nhập.', true],
  [/Not logged in/i, 'Phiên đăng nhập đã hết. Chạy lại để đăng nhập.'],
  [/fetch failed|TIMEOUT|timeout|ECONN|ENOTFOUND/i, 'Không vào được Blueprint. Kiểm tra mạng và VPN.'],
];
const NAMES = { 'vpn-connect': 'VPN', 'blueprint-login': 'Đăng nhập Blueprint', 'blueprint-punch': 'Chấm công', 'blueprint-open': 'Mở Blueprint' };

/** { text, isSetting }: isSetting when the settings popup can fix it. An unknown error is shown as it is. */
export function explain(output) {
  const [, text, isSetting = false] = KNOWN.find(([pattern]) => pattern.test(output ?? ''))
    ?? [null, output?.trim().split(/\r?\n/).at(-1) || 'Lỗi không rõ, xem log.'];
  return { text, isSetting };
}

/** What is wrong now: { name, text, isSetting }, or null. `lastRun` is today's latest run. */
export function findProblem({ vpn, login, running }, lastRun, user) {
  if (running) return null;
  if (login?.state === 'failed') return { name: NAMES['blueprint-login'], ...explain(login.message) };
  const step = lastRun?.steps.find(({ state }) => state === 'failed');
  if (step && !(step.skill === 'vpn-connect' && vpn.state === 'up') && !(step.skill === 'blueprint-login' && login?.state === 'ok')) {
    return { name: NAMES[step.skill] ?? step.skill, ...explain(step.output) };
  }
  if (!login) return { name: 'Blueprint', text: `Chưa đăng nhập bằng tài khoản ${user}.`, isSetting: false };
  if (login.state === 'unreachable' && vpn.state === 'up') return { name: 'Blueprint', text: 'VPN đã bật nhưng không vào được Blueprint. Kiểm tra mạng.', isSetting: false };
  return null;
}
