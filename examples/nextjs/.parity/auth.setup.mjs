/**
 * Ví dụ auth.setup.mjs cho Next.js (App Router / NextAuth / Cookie Session).
 * Chạy qua lệnh: `parity-check auth`
 *
 * parity-check tự động lưu `context.storageState()` vào `.parity/.auth/storageState.json`
 * ngay sau khi hàm này kết thúc.
 */
export default async function setupAuth({ page, baseUrl, env }) {
  const email = env.PARITY_AUTH_EMAIL;
  const password = env.PARITY_AUTH_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "Thiếu biến môi trường PARITY_AUTH_EMAIL hoặc PARITY_AUTH_PASSWORD."
    );
  }

  // Cách A: Đăng nhập qua UI /login (phù hợp với NextAuth Credentials, Clerk, Supabase, custom form)
  await page.goto(new URL("/login", baseUrl).toString(), {
    waitUntil: "networkidle",
  });

  await page.locator("input[name='email']").fill(email);
  await page.locator("input[name='password']").fill(password);
  await page.locator("button[type='submit']").click();

  // Đợi chuyển trang sang vùng đã đăng nhập
  await page.waitForURL("**/dashboard**", { timeout: 15000 });
  await page.waitForLoadState("networkidle");

  // Cách B (tham khảo): Nếu app có endpoint test-login tạo HttpOnly cookie trực tiếp:
  // const res = await page.request.post(new URL("/api/test-auth/login", baseUrl).toString(), {
  //   data: { email, password },
  // });
  // if (!res.ok()) throw new Error(`API login failed: ${res.status()}`);
}
