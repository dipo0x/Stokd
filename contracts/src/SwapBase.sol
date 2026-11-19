// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/**
 * Shared plumbing for Squad and Boost: one exact-in swap through a single, fixed router, and a
 * "park it if the push fails" payout.
 *
 * The router is the Velora (ParaSwap) Augustus on Base, which splits a trade across Aerodrome,
 * Uniswap and the rest. The calldata comes from the caller (the app asks Velora's API for it with
 * this contract as the beneficiary), so nothing about it is trusted. What is checked, from this
 * contract's own balances, is: the router was only ever approved the exact amount, it spent exactly
 * that, and at least `minOut` of the token came back.
 *
 * Whoever spends someone else's money (a member filling a squad, a member buying with a sponsor's grant)
 * can't choose `minOut` freely: with the swap route in their hands too, they could trade through a pool they
 * had just pushed and keep the difference. So those paths need `minOut` signed by `quoteSigner`, Stokd's quote
 * key, which signs only what an honest router quote says right now (minus the usual 1% slippage), for a few
 * minutes. The worst a caller can do is then the slippage, not the pot. If the key is ever unavailable no fill
 * or grant buy can run, but nothing is trapped: every squad can still be refunded and every grant withdrawn.
 */
abstract contract SwapBase {
    using SafeERC20 for IERC20;

    /// The only contract these swaps are ever sent to. Immutable: no one can point it elsewhere.
    address public immutable router;
    IERC20 public immutable usdc;

    /// Signs the minimum output for swaps paid with other people's money. Zero means none are allowed yet.
    address public quoteSigner;
    /// A signed quote is good for at most this long, whatever deadline it carries.
    uint64 public constant MAX_QUOTE_LIFE = 10 minutes;

    /// EIP-712, written out (OpenZeppelin's helper needs a newer compiler than this code is pinned to).
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    /// Payouts that could not be pushed (a token that refuses a wallet): token => account => amount.
    mapping(address => mapping(address => uint256)) public owed;

    event Parked(address indexed token, address indexed to, uint256 amount);
    event Claimed(address indexed token, address indexed to, uint256 amount);
    event QuoteSignerSet(address signer);

    error SwapFailed();
    error SwapSpentWrongAmount();
    error SwapTooLittleOut();
    error NothingOwed();
    error QuoteSignerNotSet();
    error QuoteExpired();
    error BadQuote();

    constructor(address router_, address usdc_) {
        require(router_ != address(0) && usdc_ != address(0), "zero address");
        router = router_;
        usdc = IERC20(usdc_);
    }

    /// Name "Stokd", version "1", this chain and this contract: a quote signed for one contract or chain is
    /// worthless on any other. Computed on every call, so it stays right on a chain fork.
    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Stokd"), keccak256("1"), block.chainid, address(this)));
    }

    function _setQuoteSigner(address signer) internal {
        require(signer != address(0), "zero address");
        quoteSigner = signer;
        emit QuoteSignerSet(signer);
    }

    /// Reverts unless `signature` is `quoteSigner`'s EIP-712 signature over `structHash`, still in date.
    function _checkQuote(bytes32 structHash, uint64 deadline, bytes calldata signature) internal view returns (bytes32 digest) {
        if (quoteSigner == address(0)) revert QuoteSignerNotSet();
        if (block.timestamp > deadline || deadline > block.timestamp + MAX_QUOTE_LIFE) revert QuoteExpired();
        digest = keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || signer != quoteSigner) revert BadQuote();
    }

    /// Swaps exactly `amountIn` USDC into `tokenOut` and returns how much arrived here.
    function _swapUsdcFor(address tokenOut, uint256 amountIn, uint256 minOut, bytes calldata swapData)
        internal
        returns (uint256 out)
    {
        if (minOut == 0) revert SwapTooLittleOut();
        uint256 usdcBefore = usdc.balanceOf(address(this));
        uint256 outBefore = IERC20(tokenOut).balanceOf(address(this));

        usdc.forceApprove(router, amountIn);
        (bool ok,) = router.call(swapData);
        usdc.forceApprove(router, 0);
        if (!ok) revert SwapFailed();

        if (usdcBefore - usdc.balanceOf(address(this)) != amountIn) revert SwapSpentWrongAmount();
        out = IERC20(tokenOut).balanceOf(address(this)) - outBefore;
        if (out < minOut) revert SwapTooLittleOut();
    }

    /// Sends `amount` of `token` to `to`. If the token refuses (blocklist, transfer rules) the amount
    /// is parked for `to` to claim, so one bad address can never block everyone else's payout.
    /// Returns whether it was sent now.
    function _push(address token, address to, uint256 amount) internal returns (bool sent) {
        if (amount == 0) return true;
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20.transfer, (to, amount)));
        sent = ok && (ret.length == 0 || abi.decode(ret, (bool)));
        if (!sent) {
            owed[token][to] += amount;
            emit Parked(token, to, amount);
        }
    }

    /// Pulls anything that was parked for the caller.
    function claimOwed(address token) external {
        uint256 amount = owed[token][msg.sender];
        if (amount == 0) revert NothingOwed();
        owed[token][msg.sender] = 0;
        IERC20(token).safeTransfer(msg.sender, amount);
        emit Claimed(token, msg.sender, amount);
    }
}
