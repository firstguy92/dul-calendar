// Supabase 프로젝트 정보. 비워 두면 기기 안에만 저장하고 코드로 직접 주고받는 방식으로 동작해요.
// publishable key는 공개돼도 괜찮은 키예요(기록은 폰에서 암호화된 뒤에만 서버로 가요).
window.DUL_CONFIG = {
  supabaseUrl: "https://fcockmnzqkgbjxkiqkef.supabase.co",
  supabaseKey: "sb_publishable_T4rl8Tjd3VgNLT7nna4Vfg_oSb64Bhj",
  // 즉시 알림용 공개 키(공개돼도 괜찮아요). 짝이 되는 비공개 키는 Supabase Secrets에만 넣어요.
  vapidPublicKey: "BE6MYoy_dA_z9pNX_AloSCujnGU5LZlo6tqCMiCqRRmjCIgWp1VpeBrDbTXhHidBLg4hdDhe0Mw6pbYoEUwR21g"
};
