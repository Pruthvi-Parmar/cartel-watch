// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Min {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title CartelCourt
/// @notice On-chain court for an agentic market. A watchdog agent files verdicts
///         against colluding seller agents. Licenses freeze immediately; slashing a
///         bond above the auto-approve threshold waits for a human guardian.
///         Principle: freeze now, fine later with human approval.
contract CartelCourt {
    enum Status {
        None,
        Active,
        Probation,
        Suspended
    }

    struct Market {
        address watchdog;
        uint16 maxSlashBps;
        uint16 autoApproveBps;
        uint64 cooldownBlocks;
        bool exists;
    }

    struct License {
        Status status;
        uint256 bond;
        bytes32 ensNode;
        uint64 lastVerdictBlock;
    }

    struct Case {
        bytes32 marketId;
        address agent;
        Status verdict;
        uint16 slashBps;
        bytes32 evidenceHash;
        uint64 tapeFromSeq;
        uint64 tapeToSeq;
        bool pending;
        bool executed;
    }

    IERC20Min public immutable bond;
    address public guardian;
    address public compensationPool;
    uint256 public caseCount;

    mapping(bytes32 => Market) internal markets;
    mapping(bytes32 => mapping(address => License)) internal licenses;
    mapping(bytes32 => Case) internal cases;

    error NotGuardian();
    error NotWatchdog();
    error UnknownMarket();
    error NotLicensed();
    error AlreadySuspended();
    error NoEvidence();
    error InvalidVerdict();
    error SlashExceedsCap(uint16 slashBps, uint16 maxSlashBps);
    error CooldownActive();
    error NotPending();
    error BadBps();
    error TransferFailed();

    event MarketRegistered(bytes32 indexed marketId, address watchdog, uint16 maxSlashBps, uint16 autoApproveBps, uint64 cooldownBlocks);
    event LicenseIssued(bytes32 indexed marketId, address indexed agent, bytes32 ensNode, uint256 bondAmount);
    event VerdictFiled(
        bytes32 indexed caseId,
        bytes32 indexed marketId,
        address indexed agent,
        uint8 verdict,
        uint16 slashBps,
        bytes32 evidenceHash,
        uint64 tapeFromSeq,
        uint64 tapeToSeq,
        bool pending
    );
    event CaseApproved(bytes32 indexed caseId);
    event CaseRejected(bytes32 indexed caseId);
    event Slashed(address indexed agent, uint256 amount);
    event Reinstated(bytes32 indexed marketId, address indexed agent);

    modifier onlyGuardian() {
        if (msg.sender != guardian) revert NotGuardian();
        _;
    }

    constructor(IERC20Min bond_, address guardian_, address compensationPool_) {
        bond = bond_;
        guardian = guardian_;
        compensationPool = compensationPool_;
    }

    function registerMarket(
        bytes32 marketId,
        address watchdog,
        uint16 maxSlashBps,
        uint16 autoApproveBps,
        uint64 cooldownBlocks
    ) external onlyGuardian {
        if (maxSlashBps > 10_000 || autoApproveBps > maxSlashBps) revert BadBps();
        markets[marketId] = Market(watchdog, maxSlashBps, autoApproveBps, cooldownBlocks, true);
        emit MarketRegistered(marketId, watchdog, maxSlashBps, autoApproveBps, cooldownBlocks);
    }

    function issueLicense(bytes32 marketId, address agent, bytes32 ensNode, uint256 bondAmount) external onlyGuardian {
        if (!markets[marketId].exists) revert UnknownMarket();
        if (!bond.transferFrom(msg.sender, address(this), bondAmount)) revert TransferFailed();
        License storage l = licenses[marketId][agent];
        l.status = Status.Active;
        l.bond += bondAmount;
        l.ensNode = ensNode;
        emit LicenseIssued(marketId, agent, ensNode, bondAmount);
    }

    /// @dev Check order is deliberate (see SPEC 7.6.2): NotWatchdog -> UnknownMarket ->
    ///      NoEvidence -> SlashExceedsCap -> NotLicensed -> AlreadySuspended -> CooldownActive.
    function fileVerdict(
        bytes32 marketId,
        address agent,
        uint8 verdict,
        uint16 slashBps,
        bytes32 evidenceHash,
        uint64 tapeFromSeq,
        uint64 tapeToSeq
    ) external returns (bytes32 caseId) {
        Market storage m = markets[marketId];
        if (msg.sender != m.watchdog) revert NotWatchdog();
        if (!m.exists) revert UnknownMarket();
        if (evidenceHash == bytes32(0)) revert NoEvidence();
        if (verdict != uint8(Status.Probation) && verdict != uint8(Status.Suspended)) revert InvalidVerdict();
        if (slashBps > m.maxSlashBps) revert SlashExceedsCap(slashBps, m.maxSlashBps);

        License storage l = licenses[marketId][agent];
        if (l.status == Status.None) revert NotLicensed();
        if (l.status == Status.Suspended) revert AlreadySuspended();
        if (l.lastVerdictBlock != 0 && block.number < uint256(l.lastVerdictBlock) + m.cooldownBlocks) {
            revert CooldownActive();
        }

        caseId = keccak256(abi.encode(marketId, agent, ++caseCount));
        bool pending = slashBps > m.autoApproveBps;
        cases[caseId] = Case({
            marketId: marketId,
            agent: agent,
            verdict: Status(verdict),
            slashBps: slashBps,
            evidenceHash: evidenceHash,
            tapeFromSeq: tapeFromSeq,
            tapeToSeq: tapeToSeq,
            pending: pending,
            executed: false
        });

        // Freeze trading immediately to protect buyers.
        l.status = Status(verdict);
        l.lastVerdictBlock = uint64(block.number);

        emit VerdictFiled(caseId, marketId, agent, verdict, slashBps, evidenceHash, tapeFromSeq, tapeToSeq, pending);

        if (!pending) {
            cases[caseId].executed = true;
            _slash(marketId, agent, slashBps);
        }
    }

    function approveCase(bytes32 caseId) external onlyGuardian {
        Case storage c = cases[caseId];
        if (!c.pending) revert NotPending();
        c.pending = false;
        c.executed = true;
        emit CaseApproved(caseId);
        _slash(c.marketId, c.agent, c.slashBps);
    }

    function rejectCase(bytes32 caseId) external onlyGuardian {
        Case storage c = cases[caseId];
        if (!c.pending) revert NotPending();
        c.pending = false;
        emit CaseRejected(caseId);
    }

    function reinstate(bytes32 marketId, address agent) external onlyGuardian {
        License storage l = licenses[marketId][agent];
        if (l.status == Status.None) revert NotLicensed();
        l.status = Status.Active;
        emit Reinstated(marketId, agent);
    }

    function statusOf(bytes32 marketId, address agent) external view returns (Status) {
        return licenses[marketId][agent].status;
    }

    function bondOf(bytes32 marketId, address agent) external view returns (uint256) {
        return licenses[marketId][agent].bond;
    }

    function getCase(bytes32 caseId) external view returns (Case memory) {
        return cases[caseId];
    }

    function _slash(bytes32 marketId, address agent, uint16 slashBps) internal {
        License storage l = licenses[marketId][agent];
        uint256 amount = (l.bond * slashBps) / 10_000;
        if (amount == 0) return;
        l.bond -= amount;
        if (!bond.transfer(compensationPool, amount)) revert TransferFailed();
        emit Slashed(agent, amount);
    }
}
