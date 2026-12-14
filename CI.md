# CI（已验证 ✅）

GitHub Actions workflow：`.github/workflows/ios.yml`（run #49213895433 验证通过）。

## 已验证的流水线

push 到 main / tag `v*` 触发 → macOS runner（Xcode）→ 安装 nsh v0.9.0（pinned）→
`nsh check` + `nsh test`（7/7 通过）→ `nsh package --target ios` →
**产物 `.nsh/out/Redline.app`（unsigned）+ `Redline.ipa`（unsigned，Payload zip，供侧载工具重签）** → artifact 上传。

## 出可安装的 .ipa（真机/TestFlight）

在仓库 Settings → Secrets 加 4 个 secret，workflow 会自动走签名分支：

| Secret | 内容 |
|---|---|
| `IOS_SIGN_IDENTITY` | `"Apple Distribution: …"` 或 `"Apple Development: …"` |
| `IOS_PROVISIONING_PROFILE` | `.mobileprovision` 文件的 base64 |
| `IOS_SIGNING_CERT_P12` | 证书 p12 的 base64 |
| `IOS_CERT_PASSWORD` | p12 密码 |

签名分支会：写 provisioning profile → 导入证书到临时 keychain →
`nsh package --target ios --sign … --profile …` → 出**签名 .ipa** → artifact 上传。

## 上传 TestFlight（可选第五步）

再加 3 个 secret/var，`nsh publish ios .nsh/out/Redline.ipa` 直传 App Store Connect：

- `APP_STORE_APP_ID`（vars，非 secret）— App Store Connect 里的数字 App ID
- `APP_STORE_ISSUER_ID`、`APP_STORE_KEY_ID`（secrets）— API key
- `AuthKey_*.p8` 内容放 secret `APP_STORE_PRIVATE_KEY`

`nsh.json` 里加 `"store": { "ios": { "appId": "…" } }`。
