// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CartelCourt, IERC20Min} from "../src/CartelCourt.sol";
import {CWBond} from "../src/CWBond.sol";

contract CartelCourtTest is Test {
    CWBond token;
    CartelCourt court;

    address guardian = address(this);
    address watchdog = makeAddr("sheriff");
    address pool = makeAddr("pool");
    address alpha = makeAddr("alpha");
    address beta = makeAddr("beta");

    bytes32 marketId = keccak256(bytes("cartelwatch.eth"));
    bytes32 evidence = keccak256("evidence-bundle");
    uint256 constant BOND = 1_000 ether;

    uint8 constant PROBATION = 2;
    uint8 constant SUSPENDED = 3;

    function setUp() public {
        token = new CWBond();
        court = new CartelCourt(IERC20Min(address(token)), guardian, pool);
        token.mint(guardian, 10_000 ether);
        token.approve(address(court), type(uint256).max);

        // maxSlash 50%, auto-approve up to 10%, cooldown 5 blocks
        court.registerMarket(marketId, watchdog, 5_000, 1_000, 5);
        court.issueLicense(marketId, alpha, bytes32("alpha"), BOND);
        court.issueLicense(marketId, beta, bytes32("beta"), BOND);
    }

    function test_smallSlashIsAutoExecuted() public {
        vm.prank(watchdog);
        bytes32 id = court.fileVerdict(marketId, alpha, SUSPENDED, 500, evidence, 1, 40);

        assertEq(uint8(court.statusOf(marketId, alpha)), SUSPENDED);
        assertEq(court.bondOf(marketId, alpha), BOND - 50 ether);
        assertEq(token.balanceOf(pool), 50 ether);
        CartelCourt.Case memory c = court.getCase(id);
        assertTrue(c.executed);
        assertFalse(c.pending);
    }

    function test_largeSlashFreezesNowAndWaitsForGuardian() public {
        vm.prank(watchdog);
        bytes32 id = court.fileVerdict(marketId, alpha, SUSPENDED, 3_000, evidence, 1, 40);

        // frozen immediately, but no money moved yet
        assertEq(uint8(court.statusOf(marketId, alpha)), SUSPENDED);
        assertEq(court.bondOf(marketId, alpha), BOND);
        assertTrue(court.getCase(id).pending);

        court.approveCase(id);
        assertEq(court.bondOf(marketId, alpha), BOND - 300 ether);
        assertEq(token.balanceOf(pool), 300 ether);
    }

    function test_rejectCaseKeepsBond() public {
        vm.prank(watchdog);
        bytes32 id = court.fileVerdict(marketId, alpha, SUSPENDED, 3_000, evidence, 1, 40);
        court.rejectCase(id);
        assertEq(court.bondOf(marketId, alpha), BOND);
        vm.expectRevert(CartelCourt.NotPending.selector);
        court.approveCase(id);
    }

    function test_revert_notWatchdog() public {
        vm.prank(beta);
        vm.expectRevert(CartelCourt.NotWatchdog.selector);
        court.fileVerdict(marketId, alpha, SUSPENDED, 500, evidence, 1, 40);
    }

    function test_revert_noEvidence() public {
        vm.prank(watchdog);
        vm.expectRevert(CartelCourt.NoEvidence.selector);
        court.fileVerdict(marketId, alpha, SUSPENDED, 500, bytes32(0), 1, 40);
    }

    function test_revert_slashExceedsCap_evenWhenAlreadySuspended() public {
        vm.prank(watchdog);
        court.fileVerdict(marketId, alpha, SUSPENDED, 500, evidence, 1, 40);

        vm.prank(watchdog);
        vm.expectRevert(abi.encodeWithSelector(CartelCourt.SlashExceedsCap.selector, uint16(9_000), uint16(5_000)));
        court.fileVerdict(marketId, alpha, SUSPENDED, 9_000, evidence, 1, 40);
    }

    function test_revert_alreadySuspended() public {
        vm.startPrank(watchdog);
        court.fileVerdict(marketId, alpha, SUSPENDED, 500, evidence, 1, 40);
        vm.expectRevert(CartelCourt.AlreadySuspended.selector);
        court.fileVerdict(marketId, alpha, SUSPENDED, 500, evidence, 1, 40);
        vm.stopPrank();
    }

    function test_revert_cooldownThenAllowed() public {
        vm.startPrank(watchdog);
        court.fileVerdict(marketId, beta, PROBATION, 0, evidence, 1, 40);
        vm.expectRevert(CartelCourt.CooldownActive.selector);
        court.fileVerdict(marketId, beta, SUSPENDED, 0, evidence, 1, 40);

        vm.roll(block.number + 5);
        court.fileVerdict(marketId, beta, SUSPENDED, 0, evidence, 1, 40);
        vm.stopPrank();
        assertEq(uint8(court.statusOf(marketId, beta)), SUSPENDED);
    }

    function test_revert_notLicensed() public {
        vm.prank(watchdog);
        vm.expectRevert(CartelCourt.NotLicensed.selector);
        court.fileVerdict(marketId, makeAddr("stranger"), SUSPENDED, 500, evidence, 1, 40);
    }

    function test_onlyGuardian() public {
        vm.prank(beta);
        vm.expectRevert(CartelCourt.NotGuardian.selector);
        court.reinstate(marketId, alpha);
    }

    function test_reinstate() public {
        vm.prank(watchdog);
        court.fileVerdict(marketId, alpha, SUSPENDED, 500, evidence, 1, 40);
        court.reinstate(marketId, alpha);
        assertEq(uint8(court.statusOf(marketId, alpha)), 1);
    }
}
