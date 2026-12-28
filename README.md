# SDGW 繁體中文

把 [SDGW 網頁版](https://sd.yongpu.net/) 的英文介面換成繁體中文的使用者腳本，鋼彈名稱採台灣譯名。玩家自製，非官方。

## 安裝

1. 安裝 [Tampermonkey](https://www.tampermonkey.net/)。Chrome／Edge 要在擴充功能的「詳細資料」打開「允許使用者指令碼」。
2. 到 [Greasy Fork](https://greasyfork.org/scripts/613263) 按安裝。
3. 遊戲語言設為 English，再重新整理網頁。

## 修正譯名

譯名都在 `sdgw-zh-tw.user.js` 的 `DICT`，直接改右邊的中文即可；`{0}`、`{1}` 是會變動的內容，請保留。歡迎開 issue 或 PR。

`node check/check.mjs` 會比對線上遊戲，列出新增和漏翻的文字。

授權：MIT
