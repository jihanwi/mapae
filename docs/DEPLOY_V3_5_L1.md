# v3.5-L1 배포 절차 (GIWA Sepolia)

PM 이 리포 루트에서 순서대로 실행한다. 서명이 필요한 명령은 전부 foundry keystore 계정(`--account <keystore>`)으로만
보낸다. 개인키를 명령이나 파일에 적지 않는다. 이 문서에는 환경변수의 이름만 적고 값은 적지 않는다.

## 요약

v3.5-L1 은 제출 후 보안 패치다. 바뀐 것은 Offering 바이트코드뿐이다.

- **audit C1 (C-T7, #97)**: `claim` 이 지갑별 상한을 강제한다. 응모하지 않은 주소는 `NothingToClaim`, 리프가
  `refund + allocation × P / 1e18 == committed[지갑]` 을 만족하지 않으면 `LeafMismatch`. 루트가 잘못돼도 각 지갑은
  자기 응모금 범위 안에서만 받는다.
- **audit C3 (C-T8, #98)**: 추첨 seed 를 온체인에서 고정한다. 마감 뒤 누구나 `lockSeed()` →
  `SEED_DELAY`(2) 블록 뒤 누구나 `revealSeed()` = `blockhash(seedBlock)` → `settle(..., seed)` 는 그 값이 아니면
  `SeedMismatch`. 운영자는 seed 를 고를 수 없다.

| 구분 | 컨트랙트 | 이유 |
|---|---|---|
| 새로 배포 | MapaeFactory (L1) | Offering 바이트코드 변경 (1 tx) |
| 새로 생김 | OfferingDeployer, StackDeployer | 팩토리 생성자가 만들고 그 팩토리에 묶여 있음 |
| 재사용 | FeeRouter 0xC8EF…5a70 | 바뀐 것 없음 |
| 재사용 | ProceedsLockDeployer 0x7555…97C9 | 권한과 상태가 없고 팩토리에 묶여 있지 않다 |
| 재사용 | DojangAnyOf, MockKRW, PoolFactory, BuybackVault, MembershipTokenDeployer | 바뀐 것 없음 |

바꾸지 않는 것: v3.4-L1 팩토리 `0x3D3aD542A0953797B5537f19d6aEc84C8b6FC227` 와 그 공모들. 옛 규칙(seed 검증 없음,
claim 은 합계 상한만) 그대로 남고, 계속 정산하고 수령할 수 있다. 권한 등록은 필요 없다(PoolFactory 는
`token.offering()`만 확인, BuybackVault 는 새 팩토리가 생성자에서 스스로 burner 로 등록, FeeRouter 에는 팩토리 등록이
없다).

## 0. 준비

머지 순서: **#97 → #98 → 이 PR** 순서로 main 에 머지한다. 머지와 배포는 같은 날 이어서 한다.

이유: `script/verify-children.js` 워크플로(3시간마다)는 main 소스로 팩토리 자식 컨트랙트를 Blockscout 에 검증한다.
main 의 Offering 소스가 바뀐 뒤에 v3.4-L1 팩토리로 새로 열린 공모는 소스가 맞지 않아 검증되지 않는다. 머지와 배포
사이를 짧게 두고, 그 사이에는 v3.4-L1 팩토리로 새 공모를 열지 않는다.

```bash
git checkout main && git pull --ff-only
```

```bash
forge build && forge test
```

둘 다 통과한 뒤 배포할 커밋 해시를 기록한다.

```bash
git rev-parse HEAD
```

| 항목 | 값 |
|---|---|
| 배포한 main 커밋 | (기록) |

## 1. 환경변수

| 이름 | 용도 |
|---|---|
| `GIWA_SEPOLIA_RPC_URL` | GIWA Sepolia RPC |
| `BLOCKSCOUT_API_URL` | Blockscout verify API |
| `DEPLOYER_ADDRESS` | keystore 계정 `deployer`의 주소 (`--sender`) |
| `PLATFORM_OWNER` | 새 팩토리의 owner 겸 platformOwner(모든 공모의 owner). 0 이면 멈춘다 |
| `SETTLER` | 정산 전용 주소. 반드시 지정한다. 비워 두려면 `0x0000000000000000000000000000000000000000` |

`PLATFORM_OWNER` 와 `SETTLER` 는 v3.4-L1 과 같은 값을 쓴다.

```bash
export PLATFORM_OWNER=$(jq -r .platformOwner deployments/giwa-sepolia-v3_4_l1.json)
```

```bash
export SETTLER=$(jq -r .settler deployments/giwa-sepolia-v3_4_l1.json)
```

다른 값을 쓰면 스크립트가 `WARNING: PLATFORM_OWNER differs ...` / `WARNING: SETTLER differs ...` 를 찍는다(막지는
않는다. 바꾸는 건 오너의 결정이다).

재사용 주소는 스크립트가 `deployments/giwa-sepolia-v3_4_l1.json`에서 읽고, 스크립트 안의 기대 주소와 다르면 멈춘다.
팩토리 설정(Guide, ProceedsBand, minRaise, FeeRecipients)은 v3.4-L1 팩토리에서 읽어 그대로 넣고, 배포 뒤 다시
대조한다. GIWA Sepolia 가 아니면 멈춘다.

## 2. 리허설 (broadcast 없음)

```bash
forge script script/DeployV3_5_L1.s.sol --account deployer --sender $DEPLOYER_ADDRESS --rpc-url $GIWA_SEPOLIA_RPC_URL --libraries src/MembershipTokenDeployer.sol:MembershipTokenDeployer:$(jq -r .membershipTokenDeployer deployments/giwa-sepolia-v3_4_l1.json)
```

로그에서 `MapaeFactory (v3.5-L1)`, `FeeRouter (reused)`(0xC8EF…5a70), owner / platformOwner, settler 를 확인하고,
`WARNING:` 줄이 없는지 본다. 리허설도 `deployments/giwa-sepolia-v3_5_l1.json`을 시뮬레이션 주소로 쓰므로 확인 뒤
지운다.

```bash
rm deployments/giwa-sepolia-v3_5_l1.json
```

## 3. 배포

```bash
forge script script/DeployV3_5_L1.s.sol --account deployer --sender $DEPLOYER_ADDRESS --rpc-url $GIWA_SEPOLIA_RPC_URL --broadcast --slow --libraries src/MembershipTokenDeployer.sol:MembershipTokenDeployer:$(jq -r .membershipTokenDeployer deployments/giwa-sepolia-v3_4_l1.json)
```

트랜잭션은 1개다(MapaeFactory).

## 4. Blockscout 검증

```bash
forge script script/DeployV3_5_L1.s.sol --account deployer --sender $DEPLOYER_ADDRESS --rpc-url $GIWA_SEPOLIA_RPC_URL --broadcast --resume --verify --verifier blockscout --verifier-url $BLOCKSCOUT_API_URL --libraries src/MembershipTokenDeployer.sol:MembershipTokenDeployer:$(jq -r .membershipTokenDeployer deployments/giwa-sepolia-v3_4_l1.json)
```

팩토리 생성자가 만든 OfferingDeployer, StackDeployer 와 공모가 열린 뒤의 자식 컨트랙트는 verify-children 으로:

```bash
node script/verify-children.js --rpc $GIWA_SEPOLIA_RPC_URL --verifier-url $BLOCKSCOUT_API_URL --deployment deployments/giwa-sepolia-v3_5_l1.json --from-block $(jq -r .deployBlock deployments/giwa-sepolia-v3_5_l1.json) --factory $(jq -r .mapaeFactory deployments/giwa-sepolia-v3_5_l1.json)
```

## 5. 결과 json

```bash
cat deployments/giwa-sepolia-v3_5_l1.json
```

키: version("v3.5-L1"), chainId, deployBlock, deployer, platformOwner, settler, feeRouter(재사용), mapaeFactory,
offeringDeployer, stackDeployer, proceedsLockDeployer(재사용), proceedsBand, dojangAnyOf, mockKRW, poolFactory,
buybackVault, membershipTokenDeployer, previousMapaeFactory(= v3.4-L1 팩토리).

`deployBlock`은 고쳐 써야 한다. 스크립트는 시뮬레이션 시점의 블록을 기록한다.
`broadcast/DeployV3_5_L1.s.sol/91342/run-latest.json`의 영수증 `blockNumber`(16진수)나 익스플로러에서 배포
트랜잭션의 블록을 확인해 그 값으로 바꾼다.

## 6. 배포 뒤 확인 (읽기만)

```bash
export F=$(jq -r .mapaeFactory deployments/giwa-sepolia-v3_5_l1.json)
```

```bash
export OLD_F=0x3D3aD542A0953797B5537f19d6aEc84C8b6FC227
```

| 확인 | 명령 | 기대 |
|---|---|---|
| settler | `cast call $F "settler()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `SETTLER` 값 (= `$OLD_F` 의 settler) |
| owner | `cast call $F "owner()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `PLATFORM_OWNER` 값 (= `$OLD_F` 의 owner) |
| platformOwner | `cast call $F "platformOwner()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | 위와 같음 |
| router(재사용) | `cast call $F "feeRouter()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | 0xC8EF125aa945aF92144ECadc39CeE1a0b7415a70 |
| 실명 판정 | `cast call $F "dojang()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | 0x87326FbbF76e724bA2bA954dAc04c3B939999f84 |
| 발행 0건 | `cast call $F "allOfferings()(address[])" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `[]` |
| 잠금 밴드 | `cast call $F "proceedsBand()((uint16,uint64,uint64,uint64))" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `(3000, 3600, 94608000, 15552000)` |
| 잠금 배포기(재사용) | `cast call $F "proceedsLockDeployer()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | 0x755568f5BB314DD67c0ffB91Db491d1f63AA97C9 |
| 새 OfferingDeployer | `cast call $F "offeringDeployer()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `$OLD_F` 의 값(0xB60e…2feF)과 다름 |
| Guide | `cast call $F "guide()(uint256,uint256,uint256,uint256,uint16,uint16)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `$OLD_F` 로 바꾼 같은 명령의 값과 같음 |
| minRaise | `cast call $F "minRaise()(uint256)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `$OLD_F` 와 같음 |
| 수수료 수령자 | `cast call $F "feeRecipients()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | `$OLD_F` 와 같음 |
| burner 등록 | `cast call $F "isBurner(address)(bool)" 0x3Ed11f7Bcc36B3603d51736652884800daa2f54c --rpc-url $GIWA_SEPOLIA_RPC_URL` | true |
| setSettler 는 owner 만 (시뮬레이션) | `cast call $F "setSettler(address)" 0x000000000000000000000000000000000000dEaD --from 0x000000000000000000000000000000000000dEaD --rpc-url $GIWA_SEPOLIA_RPC_URL` | `OwnableUnauthorizedAccount` 로 되돌려짐 |
| 옛 팩토리 무변경 | `cast call $OLD_F "feeRouter()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | 0xC8EF125aa945aF92144ECadc39CeE1a0b7415a70 |
| 옛 팩토리 settler 무변경 | `cast call $OLD_F "settler()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL` | 배포 전과 같음 |

## 7. 정산 리허설 (새 절차)

새 팩토리로 연 공모 `$O`의 deadline 이 지난 뒤 이 순서로 정산한다. `<creation-block>` 은 그 공모의
`OfferingCreated` 블록이다. 정산 키는 `SETTLER` 주소의 keystore 계정이다(v3.4-L1 기록에서는 배포자와 같은 주소다).

### 7-1. 블록 시간 측정

GIWA 블록 시간은 확인된 값이 없다. 정산 전에 측정해서 256블록(`revealSeed` 가능 창)이 실제로 몇 분인지 적어 둔다.

```bash
cast block latest --field number --rpc-url $GIWA_SEPOLIA_RPC_URL
```

```bash
cast block latest --field timestamp --rpc-url $GIWA_SEPOLIA_RPC_URL
```

```bash
cast block <latest-1000> --field timestamp --rpc-url $GIWA_SEPOLIA_RPC_URL
```

| 항목 | 값 |
|---|---|
| 측정 시각 | (기록) |
| 블록 시간 = (timestamp(latest) − timestamp(latest−1000)) / 1000 | (기록, 초) |
| 256블록 = 블록 시간 × 256 | (기록, 분) |
| SEED_DELAY(2블록) | (기록, 초) |

### 7-2. seed 잠금 (누구나)

```bash
cast send $O "lockSeed()" --account deployer --rpc-url $GIWA_SEPOLIA_RPC_URL
```

```bash
cast call $O "seedBlock()(uint256)" --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: 0 이 아닌 값(= lockSeed 가 들어간 블록 + 2). deadline 전이면 `DeadlineNotReached`, 이미 공개됐으면
`SeedAlreadyRevealed`, 앞 잠금이 아직 유효하면 `SeedLockPending(seedBlock)`.

### 7-3. seed 공개 (누구나, seedBlock 이 지난 뒤 256블록 안에)

```bash
cast send $O "revealSeed()" --account deployer --rpc-url $GIWA_SEPOLIA_RPC_URL
```

```bash
cast call $O "lockedSeed()(bytes32)" --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: `0x000…000` 이 아닌 값. seedBlock 이 아직 안 지났으면 `SeedNotReady`(기다렸다 다시). 256블록을 넘겨
`SeedExpired` 가 나면 7-2 부터 다시 한다. 그 경우 `SeedLocked` 이벤트가 2번 남고, 이는 공개 기록으로 남는다
(`docs/TRUST.md`의 남는 위험 (a)).

### 7-4. 스냅샷과 배정

```bash
node script/allocation/snapshot.js --rpc $GIWA_SEPOLIA_RPC_URL --offering $O --from-block <creation-block> --out snapshot.json
```

기대: 출력의 `suggested seed` 가 7-3 의 `lockedSeed()` 와 같다. `seed:` 경고가 찍히고 `suggestedSeed` 가 null 이면
경고가 말하는 단계(lockSeed / 대기 / revealSeed / 다시 lockSeed)로 돌아간다.

```bash
export SEED=$(cast call $O "lockedSeed()(bytes32)" --rpc-url $GIWA_SEPOLIA_RPC_URL)
```

```bash
node script/allocation/allocate.js --snapshot snapshot.json --seed $SEED --out allocations.json
```

```bash
export ROOT=$(jq -r .root allocations.json)
```

```bash
export SOLD=$(jq -r .totalSold allocations.json)
```

```bash
export RAISED=$(jq -r .totalRaised allocations.json)
```

### 7-5. settle 시뮬레이션 3개, 그 뒤 실제 정산

```bash
cast call $O "settlerRegistry()(address)" --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: `$F`.

```bash
cast call $O "settle(bytes32,uint256,uint256,bytes32)" $ROOT $SOLD $RAISED $SEED --from $SETTLER --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: 성공(출력 없음).

```bash
cast call $O "settle(bytes32,uint256,uint256,bytes32)" $ROOT $SOLD $RAISED 0x0000000000000000000000000000000000000000000000000000000000000001 --from $SETTLER --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: `SeedMismatch()` 로 되돌려짐.

```bash
cast call $O "settle(bytes32,uint256,uint256,bytes32)" $ROOT $SOLD $RAISED $SEED --from 0x000000000000000000000000000000000000dEaD --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: `NotSettleAuthority(0x…dEaD)` 로 되돌려짐.

세 가지가 기대대로면 settler 키로 실제 정산을 보낸다.

```bash
cast send $O "settle(bytes32,uint256,uint256,bytes32)" $ROOT $SOLD $RAISED $SEED --account <settler keystore> --rpc-url $GIWA_SEPOLIA_RPC_URL
```

```bash
cast call $O "seed()(bytes32)" --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: `$SEED` 와 같음(`Settled` seed == `SeedRevealed` seed == `blockhash(seedBlock)`).

### 7-6. claim 시뮬레이션 (C1 회귀 확인)

응모하지 않은 주소는 어떤 리프로도 받을 수 없다. `claim(uint256 allocation, uint256 refundAmount, bytes32[] proof)`:

```bash
cast call $O "claim(uint256,uint256,bytes32[])" 1 0 "[]" --from 0x000000000000000000000000000000000000dEaD --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: `InvalidProof()` 로 되돌려짐. claim 은 증명 검증이 먼저이고(`NothingToClaim` 검사는 그 뒤), `0x…dEaD` 의
리프는 정상 루트에 없기 때문이다. 루트에 있는 응모자 리프를 다른 주소가 부르면 리프가 그 주소로 해시되므로 역시
`InvalidProof()` 다. 응모하지 않은 주소가 들어간 루트에서 `NothingToClaim()` 이 나는 것은 단위 테스트
(`test_Claim_NonParticipantCannotClaim`, `test_NewOffering_HasSeedLockAndClaimBound`)가 확인한다.

실제 응모자 한 명으로는 `allocations.json` 의 그 지갑 값과 proof 로 시뮬레이션이 성공하는지 본다.

```bash
cast call $O "claim(uint256,uint256,bytes32[])" <allocation> <refund> "[<proof...>]" --from <그 지갑> --rpc-url $GIWA_SEPOLIA_RPC_URL
```

기대: 성공(출력 없음).

## 8. 마무리

- 웹의 주소 전환은 배포 뒤 별도 웹 티켓이다: `deployments/giwa-sepolia-v3_5_l1.json` 커밋, `addressesV3L1.ts`
  재생성, 인덱서 L1 커서, `l1Factories`, `docs/DEPLOYMENTS.md` 와 `README.md` 의 주소 표.
- 그 티켓이 들어가기 전까지 웹은 v3.4-L1 팩토리로 새 공모를 연다. 그 공모는 옛 규칙(seed 검증 없음, claim 합계 상한만)이고,
  main 소스와 바이트코드가 달라 verify-children 검증도 맞지 않는다. 가능하면 웹 티켓 전에는 새 공모를 열지 않는다.
- 웹 L1 ABI(`web/src/contracts/abisV3L1.ts`)는 C-T9 에서 이미 재생성했다(`lockSeed`, `revealSeed`, `seedBlock`,
  `lockedSeed`, `SEED_DELAY`, 새 에러와 이벤트).
- 메인넷 settler 를 누가 갖는지는 아직 정해지지 않았다(오너 결정 대기).
