/* 全ページ(order / kitchen / cashier / admin / qr)共通の設定です。ここだけ書き換えてください。 */
window.MO_CONFIG = {
  GAS_URL: 'https://script.google.com/macros/s/AKfycby8uuOzZ9DXVgVS9FUYrfSKl1EOmmgtyxmvklUs7zp2-Ix_oSYxEBsqfT3S1t60r2h4HA/exec',
                        // GASのウェブアプリURL(https://script.google.com/macros/s/…/exec)。空のままだとデモ表示になります
  FIREBASE: {              // Firebase版の接続先(null にすると今までどおりGAS版で動きます)
    apiKey: 'AIzaSyBfu05IbMQpEDKf68nKezPgzusDNBWydN0',
    authDomain: 'harubaruorder.firebaseapp.com',
    projectId: 'harubaruorder',
    storageBucket: 'harubaruorder.firebasestorage.app',
    messagingSenderId: '965404320606',
    appId: '1:965404320606:web:7c98a8704eb30d31f1a5cf'
  },
  LIFF_ID: '2012857995-4PAY37iN',            // LINE DevelopersのLIFFアプリの「LIFF ID」(例: '2001234567-AbCdEfGh')。空のままだとLINEログインなしで動きます
  MINIAPP: false,           // LINEミニアプリのチャネルで作ったLIFF IDのときは true(QRコードのURLが miniapp.line.me になります)
  LINE_REQUIRED: true,      // true:注文にLINEログインが必須 / false:LINEなしでも注文できる
  LINE_OA_ID: '@462xwwxj',         // LINE公式アカウントのベーシックID(例: '@123abcde')。入れると、友だちでないお客様に「友だち追加」ボタンを出します
  SHIFT_API_URL: 'https://script.google.com/macros/s/AKfycbz0rDq-wtdhfK8kVhPLdEhj3a7v4p8DyU25tExyRXa-k4oRw0whUIDP44GT2E6wN_eoDQ/exec',
                            // シフトアプリ(harubarushifty)のスタッフ用GAS。レジ締めの人件費に、確定シフトの出勤者・労働時間を使います
  TAX_RATE: 0,              // 0:価格はすべて税込で登録・表示(消費税を別に足さない) / 0.10:税抜で登録して10%を足す
  SHOP_NAME: '出汁と卵 夜',   // 画面上部とQRカードに表示する店名
  ALLOW_NOTE: false,        // true にすると、お客様が商品ごとにメモ(例:氷なし)を書けます
  POLL_MS: 5000,            // 厨房画面の更新間隔(ミリ秒)
  WARN_MIN: 10,             // 注文からこの分数を過ぎると経過時間が黄色に
  LATE_MIN: 20              // この分数を過ぎると赤に
};
