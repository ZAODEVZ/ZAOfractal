# ZAO Respect Token Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `ZAORespect`, a soulbound ERC-20 that the existing ZAO OREC governance contract can read as a drop-in vote-weight source, seeded by governance-only minting.

**Architecture:** OpenZeppelin v5 `ERC20` + `AccessControl`. Transfers are blocked in the `_update` hook (mint/burn only). The token implements the ORDAO `IRespect` interface (`respectOf` + `supportsInterface`) so OREC's `setRespectContract` recognises it and reads live balances at vote-time. Minting/burning is gated to `MINTER_ROLE` (granted to OREC and a one-time genesis minter). No ERC20Votes, no checkpointing, no delegation - OREC reads current balance, and soulbound-ness is what makes that safe.

**Tech Stack:** Solidity ^0.8.24, Foundry (forge), OpenZeppelin Contracts v5, Slither.

## Global Constraints

- Solidity pragma `^0.8.24` (matches the ORDAO `IRespect` interface pragma).
- OpenZeppelin Contracts v5.x only. Use `_update` for transfer hooks (v4's `_beforeTokenTransfer` does not exist in v5).
- License: `GPL-3.0-or-later` on every `.sol` file (ORDAO `IRespect` is GPL-3.0; the project inherits it).
- Token identity: name `ZAO Respect`, symbol `RESPECT`, 18 decimals.
- Soulbound: any transfer where both `from != address(0)` and `to != address(0)` MUST revert with `"ZAORespect: soulbound"`. Only mint (`from == 0`) and burn (`to == 0`) are allowed.
- Must implement ORDAO `IRespect`: `respectOf(address) returns (uint256)` (== `balanceOf`) and `supportsInterface(type(IRespect).interfaceId) == true`, using the exact ORDAO `IRespect.sol` so the interfaceId matches what OREC computes.
- No `ERC20Votes`, no `ERC20Permit`, no delegation, no checkpointing.
- Mint/`batchMint`/burn gated by `MINTER_ROLE`; role admin is `DEFAULT_ADMIN_ROLE`.

---

### Task 1: Foundry project scaffold + IRespect interface

**Files:**
- Create: `foundry.toml`
- Create: `remappings.txt`
- Create: `src/IRespect.sol`
- Create: `src/ZAORespect.sol` (skeleton)
- Create: `.gitignore`

**Interfaces:**
- Produces: `IRespect` interface (`function respectOf(address account) external view returns (uint256)`, is `IERC165`); `ZAORespect` contract constructor `constructor(address admin)`.

- [ ] **Step 1: Initialise the repo and install OpenZeppelin**

Run:
```bash
mkdir -p ~/Desktop/repos/zaofractal-contracts && cd ~/Desktop/repos/zaofractal-contracts
forge init --no-git .
rm -f src/Counter.sol test/Counter.t.sol script/Counter.s.sol
forge install OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
```
Expected: `lib/openzeppelin-contracts` present; `forge --version` works.

- [ ] **Step 2: Write `remappings.txt`**

```
@openzeppelin/=lib/openzeppelin-contracts/
```

- [ ] **Step 3: Write `foundry.toml`**

```toml
[profile.default]
src = "src"
out = "out"
libs = ["lib"]
solc = "0.8.24"
optimizer = true
optimizer_runs = 200
fuzz = { runs = 512 }
invariant = { runs = 256, depth = 32 }
```

- [ ] **Step 4: Write `src/IRespect.sol` (copied verbatim from @ordao/orec so the interfaceId matches OREC)**

```solidity
// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";

/**
 * @title Interface for respect tokens from Orec perspective.
 * Contract which act as respectContract in Orec should support this.
 */
interface IRespect is IERC165 {
    /**
     * @dev Returns the number of *fungible* Respect ``account`` has.
     */
    function respectOf(address account) external view returns (uint256);
}
```

- [ ] **Step 5: Write the `src/ZAORespect.sol` skeleton (compiles, not yet functional)**

```solidity
// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IRespect} from "./IRespect.sol";

/// @title ZAO Respect - soulbound governance + reward token for the ZAO Fractal.
contract ZAORespect is ERC20, AccessControl, IRespect {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor(address admin) ERC20("ZAO Respect", "RESPECT") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function respectOf(address account) external view returns (uint256) {
        return balanceOf(account);
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(AccessControl, IERC165)
        returns (bool)
    {
        return interfaceId == type(IRespect).interfaceId || super.supportsInterface(interfaceId);
    }
}
```

- [ ] **Step 6: Verify it compiles**

Run: `forge build`
Expected: `Compiler run successful`.

- [ ] **Step 7: Commit**

```bash
cd ~/Desktop/repos/zaofractal-contracts
git init && git add -A
git commit -m "chore: foundry scaffold + IRespect interface + ZAORespect skeleton"
```

---

### Task 2: Soulbound enforcement (transfers revert; mint/burn allowed)

**Files:**
- Modify: `src/ZAORespect.sol` (add `_update` override)
- Test: `test/ZAORespect.soulbound.t.sol`

**Interfaces:**
- Consumes: `ZAORespect` from Task 1.
- Produces: `_update(address,address,uint256)` override reverting on non-mint/non-burn transfers.

- [ ] **Step 1: Write the failing test**

`test/ZAORespect.soulbound.t.sol`:
```solidity
// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ZAORespect} from "../src/ZAORespect.sol";

contract ZAORespectSoulboundTest is Test {
    ZAORespect internal token;
    address internal admin = address(0xA11CE);
    address internal alice = address(0xA1);
    address internal bob = address(0xB0);

    function setUp() public {
        token = new ZAORespect(admin);
        vm.startPrank(admin);
        token.grantRole(token.MINTER_ROLE(), admin);
        token.mint(alice, 100 ether);
        vm.stopPrank();
    }

    function test_transfer_reverts() public {
        vm.prank(alice);
        vm.expectRevert(bytes("ZAORespect: soulbound"));
        token.transfer(bob, 1 ether);
    }

    function test_transferFrom_reverts() public {
        vm.prank(alice);
        token.approve(bob, 1 ether);
        vm.prank(bob);
        vm.expectRevert(bytes("ZAORespect: soulbound"));
        token.transferFrom(alice, bob, 1 ether);
    }

    function test_mint_allowed() public {
        assertEq(token.balanceOf(alice), 100 ether);
    }

    function test_burn_allowed() public {
        vm.prank(admin);
        token.burn(alice, 40 ether);
        assertEq(token.balanceOf(alice), 60 ether);
    }
}
```

Note: `mint`/`burn` are added in Task 3, but this test file references them; add minimal `mint`/`burn` here in Step 3 so the soulbound behaviour is testable in isolation, then Task 3 hardens access control.

- [ ] **Step 2: Run test to verify it fails**

Run: `forge test --match-contract ZAORespectSoulboundTest -vvv`
Expected: FAIL - `transfer` does not revert (soulbound not implemented) and `mint`/`burn` undefined.

- [ ] **Step 3: Implement `_update`, and minimal `mint`/`burn` (access control comes in Task 3)**

Add to `src/ZAORespect.sol` inside the contract:
```solidity
    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external onlyRole(MINTER_ROLE) {
        _burn(from, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        require(from == address(0) || to == address(0), "ZAORespect: soulbound");
        super._update(from, to, value);
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `forge test --match-contract ZAORespectSoulboundTest -vvv`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: soulbound enforcement via _update (transfers revert, mint/burn allowed)"
```

---

### Task 3: Governance-only minting (MINTER_ROLE + batchMint)

**Files:**
- Modify: `src/ZAORespect.sol` (add `batchMint`, length-mismatch guard)
- Test: `test/ZAORespect.minting.t.sol`

**Interfaces:**
- Consumes: `ZAORespect`, `MINTER_ROLE`, `mint`, `burn` from Task 2.
- Produces: `batchMint(address[] calldata to, uint256[] calldata amounts)` gated by `MINTER_ROLE`.

- [ ] **Step 1: Write the failing test**

`test/ZAORespect.minting.t.sol`:
```solidity
// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {ZAORespect} from "../src/ZAORespect.sol";

contract ZAORespectMintingTest is Test {
    ZAORespect internal token;
    address internal admin = address(0xA11CE);
    address internal minter = address(0x1111);
    address internal mallory = address(0xBAD);
    address internal alice = address(0xA1);
    address internal bob = address(0xB0);

    function setUp() public {
        token = new ZAORespect(admin);
        vm.prank(admin);
        token.grantRole(token.MINTER_ROLE(), minter);
    }

    function test_minter_can_mint() public {
        vm.prank(minter);
        token.mint(alice, 55 ether);
        assertEq(token.balanceOf(alice), 55 ether);
    }

    function test_non_minter_cannot_mint() public {
        vm.prank(mallory);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, mallory, token.MINTER_ROLE())
        );
        token.mint(alice, 1 ether);
    }

    function test_batchMint_seeds_many() public {
        address[] memory to = new address[](2);
        uint256[] memory amt = new uint256[](2);
        to[0] = alice; to[1] = bob;
        amt[0] = 110 ether; amt[1] = 68 ether;
        vm.prank(minter);
        token.batchMint(to, amt);
        assertEq(token.balanceOf(alice), 110 ether);
        assertEq(token.balanceOf(bob), 68 ether);
        assertEq(token.totalSupply(), 178 ether);
    }

    function test_batchMint_rejects_length_mismatch() public {
        address[] memory to = new address[](2);
        uint256[] memory amt = new uint256[](1);
        vm.prank(minter);
        vm.expectRevert(bytes("ZAORespect: length mismatch"));
        token.batchMint(to, amt);
    }

    function test_genesis_minter_can_renounce() public {
        vm.prank(minter);
        token.renounceRole(token.MINTER_ROLE(), minter);
        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, token.MINTER_ROLE())
        );
        token.mint(alice, 1 ether);
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `forge test --match-contract ZAORespectMintingTest -vvv`
Expected: FAIL - `batchMint` undefined.

- [ ] **Step 3: Implement `batchMint`**

Add to `src/ZAORespect.sol`:
```solidity
    function batchMint(address[] calldata to, uint256[] calldata amounts)
        external
        onlyRole(MINTER_ROLE)
    {
        require(to.length == amounts.length, "ZAORespect: length mismatch");
        for (uint256 i = 0; i < to.length; i++) {
            _mint(to[i], amounts[i]);
        }
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `forge test --match-contract ZAORespectMintingTest -vvv`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: governance-only mint/batchMint via MINTER_ROLE"
```

---

### Task 4: OREC compatibility (IRespect + supportsInterface)

**Files:**
- Test: `test/ZAORespect.orec.t.sol`

**Interfaces:**
- Consumes: `ZAORespect`, `IRespect` from earlier tasks.
- Produces: verified `respectOf == balanceOf` and `supportsInterface(type(IRespect).interfaceId) == true`.

- [ ] **Step 1: Write the failing test (it should actually pass if Task 1 was correct - this locks the contract)**

`test/ZAORespect.orec.t.sol`:
```solidity
// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ZAORespect} from "../src/ZAORespect.sol";
import {IRespect} from "../src/IRespect.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";

contract ZAORespectOrecTest is Test {
    ZAORespect internal token;
    address internal admin = address(0xA11CE);
    address internal alice = address(0xA1);

    function setUp() public {
        token = new ZAORespect(admin);
        vm.startPrank(admin);
        token.grantRole(token.MINTER_ROLE(), admin);
        token.mint(alice, 42 ether);
        vm.stopPrank();
    }

    function test_respectOf_equals_balanceOf() public {
        assertEq(token.respectOf(alice), token.balanceOf(alice));
        assertEq(token.respectOf(alice), 42 ether);
    }

    function test_supports_IRespect_interface() public {
        assertTrue(token.supportsInterface(type(IRespect).interfaceId));
    }

    function test_supports_IERC165() public {
        assertTrue(token.supportsInterface(type(IERC165).interfaceId));
    }

    function test_does_not_support_random_interface() public {
        assertFalse(token.supportsInterface(0xdeadbeef));
    }
}
```

- [ ] **Step 2: Run the test**

Run: `forge test --match-contract ZAORespectOrecTest -vvv`
Expected: PASS (4 tests). If `test_supports_IRespect_interface` fails, the `supportsInterface` override in Task 1 is wrong - fix it before proceeding.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "test: lock OREC compatibility (IRespect respectOf + supportsInterface)"
```

---

### Task 5: Invariant + fuzz suite and Slither

**Files:**
- Test: `test/ZAORespect.invariant.t.sol`
- Create: `slither.config.json`

**Interfaces:**
- Consumes: `ZAORespect` from earlier tasks.

- [ ] **Step 1: Write the invariant handler + test**

`test/ZAORespect.invariant.t.sol`:
```solidity
// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ZAORespect} from "../src/ZAORespect.sol";

/// Handler that only ever mints/burns via the minter and attempts transfers.
contract Handler is Test {
    ZAORespect public token;
    address[] public actors;

    constructor(ZAORespect _token, address[] memory _actors) {
        token = _token;
        actors = _actors;
    }

    function mint(uint256 actorSeed, uint256 amount) external {
        address to = actors[actorSeed % actors.length];
        amount = bound(amount, 0, 1_000_000 ether);
        vm.prank(token.getRoleMember(token.MINTER_ROLE(), 0));
        token.mint(to, amount);
    }

    function tryTransfer(uint256 fromSeed, uint256 toSeed, uint256 amount) external {
        address from = actors[fromSeed % actors.length];
        address to = actors[toSeed % actors.length];
        vm.prank(from);
        try token.transfer(to, amount) {
            // must never succeed for a real transfer (from != 0 && to != 0)
            assertTrue(false, "soulbound broken: transfer succeeded");
        } catch {}
    }
}

contract ZAORespectInvariantTest is Test {
    ZAORespect internal token;
    Handler internal handler;
    address internal admin = address(0xA11CE);

    function setUp() public {
        token = new ZAORespect(admin);
        vm.startPrank(admin);
        token.grantRole(token.MINTER_ROLE(), admin);
        vm.stopPrank();
        address[] memory actors = new address[](3);
        actors[0] = address(0xA1);
        actors[1] = address(0xB0);
        actors[2] = address(0xC0);
        handler = new Handler(token, actors);
        targetContract(address(handler));
    }

    /// Total supply always equals the sum of the three actor balances (no tokens leak).
    function invariant_supply_equals_sum_of_balances() public {
        uint256 sum = token.balanceOf(address(0xA1))
            + token.balanceOf(address(0xB0))
            + token.balanceOf(address(0xC0));
        assertEq(token.totalSupply(), sum);
    }
}
```

- [ ] **Step 2: Run the invariant suite**

Run: `forge test --match-contract ZAORespectInvariantTest -vvv`
Expected: PASS - invariant holds and no `tryTransfer` ever asserts (soulbound never broken).

- [ ] **Step 3: Run the full test suite**

Run: `forge test`
Expected: all tests PASS (Tasks 2-5).

- [ ] **Step 4: Write `slither.config.json` and run Slither**

`slither.config.json`:
```json
{ "filter_paths": "lib", "exclude_informational": false }
```

Run: `slither src/ZAORespect.sol --config-file slither.config.json`
Expected: no High/Medium findings. Review any Low/Informational; document accepted ones in the commit message.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test: invariant + fuzz suite (supply integrity, soulbound never breaks) + slither config"
```

---

## Notes for the next sub-projects (not this plan)

- Seed pipeline (Step 3 of the spec) consumes `batchMint` here; it needs the ZAOOS `respect_members`/`fractal_sessions`/`fractal_scores` data.
- Deploy + wiring: grant `MINTER_ROLE` to the OREC executor, run genesis `batchMint`, then the genesis minter renounces `MINTER_ROLE`. The OREC `setRespectContract(ZAORespect)` cutover is a governance proposal, out of scope here.
