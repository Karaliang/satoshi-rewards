"""產生平台用的 testnet4 錢包（P2WPKH），私鑰只寫進 backend/.env，不會印在畫面上。

用法（在 backend 資料夾內執行）：
    .venv/bin/python scripts/new_wallet.py

- 只會印出 tb1 收款地址：拿這個地址去 testnet4 faucet 領測試幣。
- 私鑰（WIF）直接寫入 backend/.env 的 PLATFORM_WIF；.env 已被 .gitignore 排除，不要上傳、不要貼給任何人（包含 AI）。
- 若 .env 已有 PLATFORM_WIF，腳本會拒絕覆寫，避免弄丟已經有測試幣的錢包。
- 部署到 Render 時，自己打開 .env 複製 PLATFORM_WIF 的值，貼到 Render 的 Environment 設定。
"""
import os
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from embit import ec  # noqa: E402
from embit.networks import NETWORKS  # noqa: E402
from embit.script import p2wpkh  # noqa: E402

ENV = Path(__file__).resolve().parent.parent / ".env"


def main():
    lines = ENV.read_text(encoding="utf-8").splitlines() if ENV.exists() else []
    for ln in lines:
        k, _, v = ln.partition("=")
        if k.strip() == "PLATFORM_WIF" and v.strip():
            print("backend/.env 已經有 PLATFORM_WIF，為避免覆蓋現有錢包，這次不產生新的。")
            print("要看地址：啟動後端後打開 http://localhost:8000/api/withdraw/platform")
            sys.exit(1)

    key = ec.PrivateKey(secrets.token_bytes(32))
    net = NETWORKS["test"]  # testnet3/testnet4/signet 共用 tb1 與 WIF 前綴
    address = p2wpkh(key.get_public_key()).address(net)

    lines = [ln for ln in lines if ln.partition("=")[0].strip() != "PLATFORM_WIF"]
    lines += ["# 平台測試網錢包私鑰（只限 testnet4，不要上傳、不要分享）", f"PLATFORM_WIF={key.wif(net)}"]
    ENV.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.chmod(ENV, 0o600)

    print("已產生平台測試網錢包，私鑰已寫入 backend/.env（不會顯示在這裡）。")
    print()
    print("平台收款地址（拿去 faucet 領 testnet4 測試幣）：")
    print("   ", address)
    print()
    print("下一步：重新啟動後端 → /api/health 的 withdraw_mode 會變成 live。")


if __name__ == "__main__":
    main()
