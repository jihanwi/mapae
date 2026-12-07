# MAPAE: 심사위원 안내 (GASOK Phase 4)

마패는 GIWA의 토큰 런치패드입니다. 본딩커브 발행과 정가 공모 두 가지 길이 있고, 둘 다 고객확인(도장)을 마친 지갑만 발행할 수 있습니다.
규칙과 컨트랙트 주소는 [`README.md`](../README.md), 화면별 설명은 [GitBook](https://mapae.gitbook.io/mapae)에 있습니다.

**심사용 앱: https://mapae-gasok-7k2.vercel.app** (GIWA Sepolia 테스트넷, 로그인 없음)

1. 지갑 없이: 토큰 목록에서 예정, 실명 전용, 졸업 토큰을, 공모 목록에서 정산 완료와 환불된 공모를 볼 수 있습니다.
2. 지갑을 연결하고 "거래 준비하기"에서 테스트 ETH, 테스트넷 실명 인증, 테스트 KRWs를 받습니다. 인증 전에는 실명 전용 토큰 매수가 막힙니다.
3. "발행"에서 "시각 정하기"로 예고 발행하면 시작 전에는 발행자도 살 수 없고, 시작 후 10분은 "한도까지" 매수가 총공급의 2%에서 멈춥니다.

| 컨트랙트 | 주소 |
|---|---|
| CurveFactory (v3.6) | [`0xC872B81fBFE7853531970F1aFBC1ab6b47078Cc5`](https://sepolia-explorer.giwa.io/address/0xC872B81fBFE7853531970F1aFBC1ab6b47078Cc5) |
| MapaeFactory (v3.5-L1) | [`0x8af44eC05162b1aa2367AC0C26eF11Fa22cD5F98`](https://sepolia-explorer.giwa.io/address/0x8af44eC05162b1aa2367AC0C26eF11Fa22cD5F98) |
| FeeRouter (v3.3-L1) | [`0xC8EF125aa945aF92144ECadc39CeE1a0b7415a70`](https://sepolia-explorer.giwa.io/address/0xC8EF125aa945aF92144ECadc39CeE1a0b7415a70) |
| DojangAnyOf | [`0x87326FbbF76e724bA2bA954dAc04c3B939999f84`](https://sepolia-explorer.giwa.io/address/0x87326FbbF76e724bA2bA954dAc04c3B939999f84) |

모두 Blockscout에서 소스가 검증돼 있습니다. 전체 배포 기록은 [`docs/DEPLOYMENTS.md`](DEPLOYMENTS.md)에 있습니다.

MapaeFactory는 제출 뒤인 2026-12-08에 v3.5-L1로 바뀌었습니다. 보안 패치 두 가지(배정 받기의 지갑별 상한 확인, 추첨 seed의 온체인 고정)를 넣은 배포이고, 새 공모는 이 팩토리에서 열립니다. 제출 당시 팩토리 v3.4-L1([`0x3D3aD542A0953797B5537f19d6aEc84C8b6FC227`](https://sepolia-explorer.giwa.io/address/0x3D3aD542A0953797B5537f19d6aEc84C8b6FC227))과 그 전 팩토리에서 열린 공모는 그대로 남아 있고 앱에도 계속 보입니다.

---

아래는 GASOK 1기 제출 때의 기록입니다. 당시 마패는 크리에이터 회원권 플랫폼이었고, 이 컨트랙트들은 GIWA Sepolia에 그대로 남아 있지만 지금 웹 앱에는 나오지 않습니다.

## (기록) 심사위원용 5분 워크스루 (GASOK 1기)

> 최종 배포 기준 (M5, GIWA Sepolia · 배포 전부 verified). 전체 주소 표: [`docs/DEPLOYMENTS.md`](DEPLOYMENTS.md)
>
> **🌐 MVP 데모: https://mapae-gasok-7k2.vercel.app** — 지갑 연결 → 온보딩 2클릭(테스트 KRWs + 실명 인증 데모) →
> 라이브 공모(홈 최상단의 「응모중」 카드) 응모 → 정산된 회원권으로 거래·리딤·후원 체험. 아래 explorer 워크스루와 같은 컨트랙트를 사용한다.
>
> 체험 공모는 48시간 주기로 새로 열립니다 — 응모 기간 12~48시간 밴드가 온체인에 강제돼
> 있기 때문입니다(`Offering.sol` MAX_DURATION). 데모라고 예외를 두지 않았습니다.
> 마감된 시점에 보고 계시다면, 아래 explorer 워크스루로 정산 완료된 A·B의 전체 수명주기를 그대로 확인하실 수 있습니다.

MAPAE는 GIWA 위의 크리에이터 온체인 회원권 플랫폼입니다 — **발행(정가 공모) · 유통(AMM
정가 상장) · 소비(리딤·후원 소각)** 세 개의 시장이 전부 온체인이며, 아래 explorer 링크를
순서대로 클릭하면 전체 수명주기를 5분 안에 확인할 수 있습니다.

## 1. 발행 — 검증된 크리에이터만, 정가 공모

| 확인할 것 | 링크 |
|---|---|
| Factory `createOffering` — Dojang Verified 크리에이터가 스택 전체(토큰·공모·리딤·베스팅·후원)를 한 트랜잭션에 배포 | [tx](https://sepolia-explorer.giwa.io/tx/0xb610613d61a975b77c0b65e24d16003f5c1d5cd2d89970418293373eb1c5ffad) |
| 팬 6명 응모 (지갑당 한도 L·실명 검증·발행자 자기응모 차단) + 부분 취소 1건 | [Offering A](https://sepolia-explorer.giwa.io/address/0xdE5c071C58553A9fd8662eDdD51A30bAFCfabaec) |
| **DojangEASAdapter** — 실제 GIWA DojangScroll·EAS predeploy를 조회하는 검증 어댑터 (GIWA-Native) | [adapter](https://sepolia-explorer.giwa.io/address/0x69903dD3b32B5EC3BB8DE8D167053ec80e4b3566) |

## 2. 정산 — 공개 검증 가능한 배정 + 원자적 상장

| 확인할 것 | 링크 |
|---|---|
| `settle` 트랜잭션 1개 안에서: 민트 → 미판매분 소각 → **AMM 풀 정가 시딩** → **LP 지분 0xdEaD 민트** → 대금 배분 | [settle A](https://sepolia-explorer.giwa.io/tx/0xb3f3921a854547741b1053e5f0603e339dd09446a3ecdfac230ae3fa1fbc7abb) |
| `Settled` 이벤트의 시드 — 배정(균등+가중추첨)은 결정론적: 누구나 `script/allocation/`으로 재계산해 머클루트 일치를 검증 | 같은 tx |
| Offering B: **UnsoldBurned** — 미달 공모의 미판매분 40% 즉시 소각 (`Transfer → 0x0`) — "더 희소하게 태어난다" | [settle B](https://sepolia-explorer.giwa.io/tx/0x0f14b9234708021ad0d4427ea705dc8dfaa1a64cac14cedd27252be28be9091f) |
| **상장 순간** 스팟가 = 공모가 P — settle A tx의 시딩 이벤트(LiquidityMinted: **75만 KRWs / 75장** = 10,000 KRWs/장)에서 확인. 현재 풀 스팟은 이후 데모 거래를 반영한 값. LP 지분 100% = 0xdEaD 보유 (러그 구조적 불가, 불변식 7·11) | [settle A](https://sepolia-explorer.giwa.io/tx/0xb3f3921a854547741b1053e5f0603e339dd09446a3ecdfac230ae3fa1fbc7abb) · [MapaePool A](https://sepolia-explorer.giwa.io/address/0x23CAB150FA6Ca1503aA1FA10B1C7FE3b88db7CB6) |

## 3. 유통 + 소비 — 플라이휠

| 확인할 것 | 링크 |
|---|---|
| AMM 매수/매도 — 수수료 2% 3분할: 크리에이터 로열티 1% + 소각 0.5% + LP 0.5% | [매수](https://sepolia-explorer.giwa.io/tx/0xc0b19bfa4bfe534f6fe988c9aabe340598d3dc265239d379c3240ef96547156c) · [매도](https://sepolia-explorer.giwa.io/tx/0xd497d2a294f9c559a2a62ee6a3d3b46fdf768c5d8d7c7d79b265c1d034a23015) |
| 매도 시 토큰 0.5% 즉시 소각 (`Transfer → 0x0`이 모든 매도 tx에 포함) | 매도 tx 내 이벤트 |
| 후원 `sponsorKRWs` — 10%는 풀에서 매수 후 소각, 90% 크리에이터, 메시지가 이벤트에 (방송 오버레이) | [tx](https://sepolia-explorer.giwa.io/tx/0xd9e31a26f798542bc21d6b6684101b97eb09b2f6e494ab07d98ac4f92dc5a745) |
| `convertAndBurn` — 적립된 소각 수수료로 누구나 바이백·소각 실행 (미니 BuybackVault) | [tx](https://sepolia-explorer.giwa.io/tx/0xd0d0b339290ad6a64d3b8019ec7462ca511400fbd84d3c07bcc8c007534f4a00) |
| 리딤 — 회원권을 소각하고 혜택 클레임 (시세 무관 장수 고정). **1장 소각 항목(「디지털 팬 배지」)** 이 A·B 양쪽에 있어 소액으로 체험 가능 | [tx](https://sepolia-explorer.giwa.io/tx/0x85f176ee0d093bb86558d6fa541067c93e6ab3d8f45afffdee045dbdb216166f) |
| 크리에이터 베스팅 — 클리프 6mo 이전 릴리즈 0 (불변식 6) | [MapaeVesting A](https://sepolia-explorer.giwa.io/address/0x4E0528b1C72073d55583332915f75A7cf2F7422f) |

## 신뢰할 수 있는 이유 (요약)

- **논업그레이더블 전 모듈** + 민트 권한 정산 시 영구 소각 — 공급 조작 불가
- 조작된 배정 루트가 있어도 온체인 회계 상한이 초과 인출 차단 (`docs/TRUST.md`)
- 정산 지연·미달 시 **누구나** 환불 개시 가능 (escape hatch) — 자금 잠김 없음
- 145개 Foundry 테스트 (invariant 14 포함) + 결정론적 배정 파이프라인 공개
- **제출 컨트랙트 13종(타입) · 배포 주소 전량 Blockscout verified** — 소스와 바이트코드가 explorer에서 대조 가능

## 리포 가이드

`docs/SPEC.md`(설계 SSOT) · `docs/TRUST.md`(신뢰 모델·알려진 한계) ·
`docs/DOJANG.md`(실 Dojang 연동) · `docs/DEPLOYMENTS.md`(주소·아키텍처) ·
`script/allocation/README.md`(배정 재계산 절차)
