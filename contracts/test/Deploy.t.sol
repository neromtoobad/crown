// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {CrownToken} from "../src/CrownToken.sol";
import {CrownFaucet} from "../src/CrownFaucet.sol";
import {Realm} from "../src/Realm.sol";
import {Races} from "../src/Races.sol";

/// The deploy script's wiring, run in-process (no network, no file written).
contract DeployTest is Test {
    function test_deployWiresEverything() public {
        Deploy s = new Deploy();
        address me = address(s); // the script contract deploys as itself here
        address server = makeAddr("server");
        Deploy.Deployed memory d = s.deploy(me, makeAddr("treasury"), address(0), 1 days, server);
        CrownToken token = CrownToken(d.token);
        Realm realm = Realm(d.realm);
        assertGt(d.sim.code.length, 0); // the real whole-number simulator is deployed
        assertEq(token.totalSupply(), 1_000_000_000 ether);
        assertEq(token.balanceOf(d.faucet), 100_000_000 ether);
        assertEq(token.balanceOf(d.realm), 1_000_000 ether);
        assertEq(realm.libraryBank(), 1_000_000 ether);
        assertEq(token.balanceOf(me), 1_000_000_000 ether - 101_000_000 ether);
        assertEq(realm.races(), d.races);
        assertEq(address(Races(d.races).sim()), d.sim);
        assertEq(address(Races(d.races).realm()), d.realm);
        assertEq(realm.owner(), me);
        assertEq(Races(d.races).owner(), me);
        assertEq(CrownFaucet(d.faucet).owner(), me);
        assertEq(CrownFaucet(d.faucet).dripper(), server);
        assertEq(realm.treasury(), d.treasury);
        assertEq(realm.seasonSecs(), 1 days);
        // A real simulator address is used as given.
        Deploy.Deployed memory d2 = s.deploy(me, me, d.sim, 7 days, address(0));
        assertEq(d2.sim, d.sim);
    }
}
