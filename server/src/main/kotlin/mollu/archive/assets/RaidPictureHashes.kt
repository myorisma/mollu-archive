package mollu.archive.assets

/**
 * The 미래시 card pictures the code knows (spec 11.1 v1.185, design standard 52.3), `raid_pictures`:
 * the full SHA-256 of what is stored (the file, or the WebP the upload makes from it), by kind and
 * name. The upload and the fill refuse any other bytes, so adding or changing a picture is a code
 * change. A name without an entry draws the card's fallback.
 * The pictures themselves are never in the repository.
 *
 * - [MULTI_FLOOR_RAID]: the 제약해제결전 bosses by `PathName` stem, and the shared background.
 * - [DRILL_ENEMY]: the enemy picture of each drill type (사격 Boxcat_Terror, 돌파 Totem03_TimeAttack,
 *   방어 Sweeper_Decagram_Taser_White, 호위 Avantgardekun_Millenium_AR), and the one drill background.
 * - [TIMEATTACK_RULE]: every rule icon a drill's highest difficulty uses in SchaleDB's 2026-12-14
 *   data, without the terrain and armor rules, by SchaleDB's icon key.
 * - [ARENA_MAP]: the twelve 전술 대회 maps by their key in lower case, the hidden map and the lobby
 *   tile.
 * - [MAIN_VOLUME]: the home's main story volume banners by our slug (spec 11.1 v1.209), by the SHA-256
 *   of the lossless WebP the upload makes; a `main_story` entry names one by its `pictureKey` (v1.219).
 * - [TREASURE]: the 보물찾기 treasure pictures by `<event ID>-<width>x<height>-<board|icon>`, by the
 *   SHA-256 of the lossy WebP the upload makes.
 * - [BOSS_PORTRAIT]: the boss page's tall boss pictures by boss key (spec 11.1 "Boss page tall pictures"), by
 *   the SHA-256 of the lossy WebP the upload makes from the cropped PNG.
 */
object RaidPictureHashes {
    val MULTI_FLOOR_RAID: Map<String, String> =
        mapOf(
            "chokmah" to "b26edfba2180d7431c39dfed216d75b469531d3b1e73d0dc927898488687944a",
            // EnemyInfo_EN0008_Original_01 (454x452) from 2026-12-15; before Portrait_Raidboss_EN0008_01.
            "set" to "d24d21f40e930722848b3d95ea287fb5b2c96b5235a3adee57af5bd2b5d5c2fe",
            "tiphareth" to "9fa519fa84ba22c6e09358fd6e8d0657bc60e2b3a940bf0251abb43fc4ce8de2",
            // Pre-cropped from MultiFloorRaid_Lobby_BG (2048x630 at y 600, 1846x568, WebP q80; 52.3).
            RaidPictureKind.LOBBY_BG to "322036dbba924e2c5e2dca35f9822d585b0f67b0ac06530f6ab111ccb0404383",
        )

    val DRILL_ENEMY: Map<String, String> =
        mapOf(
            "defense" to "b7f115c5958b076dd0b645c165340f43a28acb4b50419535e75473fb74d91974",
            "destruction" to "3f125b89e74d8aa9536e86dfc50aca42d92569e0b5faefe68b9676f5c12326f1",
            "escort" to "a08911fb0b73567d3e37ec6783350b2fc412123c52718236cf768bb0571e1edd",
            // BG_Cheerleading_Collection (400x300 JPEG, as it is), the one drill background (v1.190).
            RaidPictureKind.DRILL_GROUND to "86c4caf8df3adbbdae913ff9aa13c93403849813d181aa18de727893e6d217e6",
            "shooting" to "13e31dfeca9cc8a04adc6fc0e97bff1337241a8fc288f67c78074c26adf27a2c",
        )

    val TIMEATTACK_RULE: Map<String, String> =
        mapOf(
            "timeattackgeas_icon_ally_buff_attackpower" to
                "cf027c7ac85268a1b99e4e78f5281c8978d6a63e1c021c1b924af3df6655db4f",
            "timeattackgeas_icon_ally_buff_buffcopy" to
                "4f0b6417b5b4a3ba9f27d1cc5ab7eaa6300cbd2af60d8a66a7953012aae17da3",
            "timeattackgeas_icon_ally_buff_criticalpoint" to
                "ebda65604374fc86319ea1ecf1e6f0ee38fe422a6df650cbe87e66af78d1369e",
            "timeattackgeas_icon_ally_buff_damageovertime_extradamage" to
                "87963c1f0a4b13d94139e83a3560f0ee385d68cff560609f8918294fd1890c4d",
            "timeattackgeas_icon_ally_buff_dualbuff" to
                "534d59d51009c0d1541792dc29e9f4fc03b319ffc7fbe3fd31c3c5e7709a384e",
            "timeattackgeas_icon_ally_buff_enhancebasicdamagerate" to
                "f25ba31fa79d5f082fc37a9e8d6471bd0efcbf2e82559ef9518b546c3f10a107",
            "timeattackgeas_icon_ally_buff_enhancemysticrate" to
                "8d63e1c9295648b9675ea498e117f7fc18c79aca3011ba8adafeb62f1f493c50",
            "timeattackgeas_icon_ally_buff_enhancepiercerate" to
                "ef1491b1fe9fef30cdbc828e53f3b1abc757ebe34ac5406fd26af22981e5a28e",
            "timeattackgeas_icon_ally_buff_knockback" to
                "b34abbc6b9857130e3f533b771eabda7d354c663d6cdfe5bce24d9899ff796f7",
            "timeattackgeas_icon_ally_buff_regencost" to
                "d10d1b2557940c6d617c5119e7b83c9df32bda3ddac8d0e56d40e247aae2c976",
            "timeattackgeas_icon_ally_buff_statchange_damageratio2increase" to
                "346b6e2f9bdd399bea0c07f52ccdb4abb3e8d420822283ab9630bfc1daea71c0",
            "timeattackgeas_icon_ally_buff_totem_explosion_heal_bonus" to
                "633ea595b052b293155dc7935c07b8c76af975a781d6496a682e686358019c36",
            "timeattackgeas_icon_ally_damage_maxhp_triggerperiodic" to
                "02e0cba2bbd6881ac3b05d7b3a9da55a5a8a708876071e2220925a7cf3c8eb44",
            "timeattackgeas_icon_ally_debuff_attackpower" to
                "4080f79819d5844d1bcdd7f297c22fe1025c5df508aed373ed797be8513429db",
            "timeattackgeas_icon_ally_debuff_defensepower" to
                "c4b2d1ffe8463dd966cba4ea71f68f70e458e04e237af9fce9971bfe4ec09c72",
            "timeattackgeas_icon_ally_debuff_healeffectiveness" to
                "b2a9cfb0e624ebb9e59825ca16d503396fff57c1aa7879c74a8e17f0fbddbc38",
            "timeattackgeas_icon_ally_debuff_maxhp" to
                "8ec4491782e6e4263b41573607ac5fe30d9ffa97fdd1ec81aee040d4bbb0e600",
            "timeattackgeas_icon_ally_debuff_normalattackspeed" to
                "ff9ddc248731fe7bff71a111783720e9f9f064f426eccb3db6ff989a4c0eb3f3",
            "timeattackgeas_icon_ally_debuff_statchange_damageratio2decrease" to
                "f44b28549065ea72ee72f803e8cae7062d6f3da7ff84751d2cf3921b8bf2c862",
            "timeattackgeas_icon_ally_special_areadamage_attackbytsa" to
                "58a6d91f0e132f512bc9d6a389fae27bc042f6344bf4aea0cb4d1dce6011e87f",
            "timeattackgeas_icon_ally_special_damage_multiple" to
                "1312422e412df00f1091cbcfdd36088958e364d30ec3fcdf9b55f26b3acf534b",
            "timeattackgeas_icon_ally_special_dispel_buff" to
                "e6b9386f93bfd6ee4a63dafa29e8645a9083043894436ab26eea1df100781f45",
            "timeattackgeas_icon_ally_special_dispel_triggerheal" to
                "eaff4e6e8ec5d3985d8c0b806c6fd980d1706fbcea77d3ca0a99d0bf719635ab",
            "timeattackgeas_icon_ally_special_immunedamagebyskilltype" to
                "066f2aec05f4d9d8e780e0b3e48afff741b468cbb738c6e7770b978f31d404d6",
            "timeattackgeas_icon_debuff_regencost" to
                "baa7cabd49ab4e4c96f71f324414d832a43adf3de94298c3411b325d62520c0b",
            "timeattackgeas_icon_enemy_buff_accuracypoint" to
                "7aa49ef30c9c0902365624f024088e0f2895fccf6a24fd4cb22457fbdbe03833",
            "timeattackgeas_icon_enemy_buff_attackpower" to
                "9c459d99b72465933990bdbde49701e6e65a9920879c0d9bd3a29eb0e9c4a556",
            "timeattackgeas_icon_enemy_buff_criticalchanceresistpoint" to
                "60db2aa8076abea9580cd7fe9a543c1553ebc808cb24e1ffeb7ad6bacb270f2a",
            "timeattackgeas_icon_enemy_buff_damagedlimit" to
                "4bdf01efec51849893568ca57e62c3031cbc45dbf5cd325b9286f4b0f6b4ed4f",
            "timeattackgeas_icon_enemy_buff_damagedratio" to
                "df82677e425aa6d46f81bc3f42094c8d3bfa42aac74b8caba72ecca947ab910e",
            "timeattackgeas_icon_enemy_buff_defensepenetration" to
                "e18dcedea4ad77b49d92157c9af00cddf1747184b5a1a4786d58b39266547437",
            "timeattackgeas_icon_enemy_buff_defensepower" to
                "563a276d40c9c314535edfe30cdf269cc303ef8d07367b424a47d8542a8058a4",
            "timeattackgeas_icon_enemy_buff_dodgepoint" to
                "658003166f4c90ace7a658477a368d5cfe763738d74ad0eb4d1882229f3950b2",
            "timeattackgeas_icon_enemy_buff_explosion" to
                "44411cc4ff5102817d7d3fd532b0299ca4a756c6f6d6e4dc1df83644b2baa345",
            "timeattackgeas_icon_enemy_buff_healbyhitdamaged" to
                "b2e182f5688f12e309ab95364e4f3667df3c158e38ef43af862a7698e2911393",
            "timeattackgeas_icon_enemy_buff_maxhp" to
                "b090f8958e1b6bed358368a4cb92145bfa922a2fd29db878c7b7e3172ab58d5a",
            "timeattackgeas_icon_enemy_buff_reduceexdamagedrate" to
                "de8db25d675ba3a2c1686c453584f94a577730348dddf40eb3912d88982e1bea",
            "timeattackgeas_icon_enemy_buff_shield" to
                "fdf125142f0bc6973bba609b9ad6c838b0cebc2fc0340c14450c0e414ef5e7c5",
            "timeattackgeas_icon_enemy_debuff_damageratio2increase" to
                "d9123dae1bfc90d6064546508d5fec68173acb4b64ee28d717d7fd96805aa548",
            "timeattackgeas_icon_enemy_debuff_fatalpoison" to
                "2c5255c88a2646302dccc2e0144aefc35858dbf911098737acd47cefbb4a77d1",
            "timeattackgeas_icon_enemy_debuff_reduceweakdamagerate" to
                "e592eb2135ce81c8cd5ccc1f868fbb47c92b0eb449558903501895519be6e56f",
            "timeattackgeas_icon_enemy_special_attackpower_costregen_charactercount" to
                "14ae1b7d84da0515b94324cab0a03b60d2c67859de19b088cb6e126e137d214f",
            "timeattackgeas_icon_enemy_special_crowdcontrolgauge" to
                "59673667dafec1907de2f06f9a0613b4853f81395f78b61a3ffc34be540085d5",
            "timeattackgeas_icon_enemy_special_damage_multiple" to
                "faec0226d18efeb72dc57a19954d86eea5f26b56dee49ef7c9054536431e8bfc",
            "timeattackgeas_icon_enemy_special_damage_triggeraddcrowdcontrol" to
                "bd6c04baf99844d46487ae1d767d03745ca25530891ba0a6eb591f30e01e83cf",
            "timeattackgeas_icon_enemy_special_damage_triggerdied" to
                "7292659fc07b45de572d0a6a2b0cf9eaacfe0ab12c57ae914211511772852100",
            "timeattackgeas_icon_enemy_special_damage_triggerheal" to
                "0937d0a5692c7edc7f8da3f3eef3ae4ed4b71192e0ff2945f61a39a8a804609a",
            "timeattackgeas_icon_enemy_special_damagedmultiplierbydamageovertime" to
                "ed0a30a95a21cb6f57aed770f272059b5d60ff8b1bf49e1f1d373e763896fc34",
            "timeattackgeas_icon_enemy_special_firearea" to
                "27d5118d4be0cf3199f6fa90be5697ea49654e75dcb4886d490084a512f7fde0",
            "timeattackgeas_icon_enemy_special_immediateheal" to
                "a85d925adb689babbfc4ccf2689e02410f814aeac307c0ab6fcaa719619a3f2a",
            "timeattackgeas_icon_enemy_special_immunedamagebyskilltype" to
                "2e5ac4a1df60fb88c3156c2ea5874f050642ed8c96c6799fd8b13a00b066c391",
            "timeattackgeas_icon_npc_debuff_costdamage" to
                "28eee35d85b5249c01bcb41c430b35dd214a2ee16c645ed4e4d46fbddfac26a8",
            "timeattackgeas_icon_npc_debuff_elctricshock" to
                "031b228fc3886241d6346feb2003b0fee9a0d6596027d7e2f74b974692298121",
            "timeattackgeas_icon_npc_special_damagebymaxhp" to
                "d97ece59172cc751fc12367ceb0160e3dd43e0d89fbd9655866cbf076c7aea5f",
            "timeattackgeas_icon_npc_special_debuff" to
                "a25aaac0826391d45a635bb2d861bccdd8b23f1e2b9cb491b6de4762a49a3d18",
            "timeattackgeas_icon_npc_special_healconvertdamage" to
                "bafb7711d5efab1794eb3d71ab39b901bd6838148d5a40d82318878b5b8ee3ff",
            "timeattackgeas_icon_npc_special_immediateheal" to
                "64174b1404637759e697085371d176f6baec6d9a812efa93e9931ec8828c6a9b",
        )

    val ARENA_MAP: Map<String, String> =
        mapOf(
            "indoor_01" to "3a77fc2258dd19a96d71ae1c35489166629d47ff09385a58f32965badb4cd370",
            "indoor_02" to "38a9348daec1478dc06010c5fb58313a728de560f1f77ed0b81cf61a002534cb",
            "indoor_03" to "e4078a25d581b660da42e8b2cfaa67f35b0cb2078c5f7176f0867f6f3d366a1f",
            "indoor_04" to "afe623326359b5ad01be4cea7eab8094cae718382d88616eee1f4b950c67d006",
            "outdoor_01" to "3dcf141375374a94ad2d499f72c9ddd974803f1e5d398e774a1332c69707dcfb",
            "outdoor_02" to "ea37d0cb17cf0924358620bc33dca955b0dcc8344e90f7b4c5c5b515d3ee1a90",
            "outdoor_03" to "68c781b297d036688f65c5b61eccc56ab70c9a7d078f72392f9d7f22c2ae6ead",
            "outdoor_04" to "1808243e2438ef6be0c1007f28c87ab748e7af52ddb83ae67f2fdaab6f649f54",
            "street_01" to "1de31c31c432ca88341a7d9eabf67341f424eb2ee197a67b85594f1f895629ea",
            "street_02" to "dbe5953bb3c3a4f4803fcb8f960f7c01cdb3f95f98ac0d5a17eedac0fc4263b0",
            "street_03" to "3560cc49501c97d39cac2b952f699ceaa5fd0ca229a231576efc99ffb8186cb6",
            "street_04" to "771c0a6345a9bf5c315ed2a268e345ee95d47fb6f05d4083749e5de077192c66",
            "obscured" to "15dc0dd2fbeb746eddfd90057b3c7d9590f41b8c5e00b9c43f6d05e633aab72c",
            "contents_image_arena" to "4d453f4a7591528136f2e25848ff9d94ee26e03a02d851a3d64288e40f99c8a2",
        )

    val MAIN_VOLUME: Map<String, String> =
        mapOf(
            "part2-prologue" to "6b2264a86f205913299b28a7475206da65c2574fe8ae8580403ecd7fec1a864f",
            "part2-vol-1" to "5a06ad4f806836bf29f895d7767c896c38e8884ef64f1c4b4e1b40c56087dc04",
            "part2-vol-2" to "581b2776f3035c88282b374570b912a5c5c0d133258ce4f4e69b7552b86c3e1d",
            "part2-vol-3" to "ea58bf173d94719ae7d9e7ca0f96501f26ec34556a15a92b64fa3ce82e96d9ee",
            "vol-4" to "e0b20cc06232d7d5945b7f0ecebff4d56a6928db9f8aaa522df96f3963cc28f1",
            "vol-5" to "2119bc11ba0661ac5339e1fd0456ab73142901d11143cf444287721a7a4f9baa",
            "vol-6" to "33de566d51f12af7adf3509d80b7b4fee7d10b9fa532d345920cb6128055b45d",
        )

    val TREASURE: Map<String, String> =
        mapOf(
            "840-1x4-board" to "7798f225eee2ddb97f17768a5e5b20d23c4d45a07f592bdaf7fba214ca239e6a",
            "840-1x4-icon" to "05e4e65ec3adfda19d98194575a279d4ae7257f123fd587ff2165d48a1b2008b",
            "840-2x1-board" to "3ce646f595f1f2c448346dc0c9ab065588d87251eb2cb38d68f2a644012334fa",
            "840-2x1-icon" to "e44976532cf0b214b071c91e6941cc82b1925a4a8f53c32e959f6ad76e3344cc",
            "840-2x2-board" to "6d345b8f9692e9f2e00f4101555a5d1045a88a8e6776b895add78b8f77bc03f6",
            "840-2x2-icon" to "6a184bae79d2cd28f2072ffbad6dd77b08425944e8fe0e54e6cd30f58223045e",
            "840-3x1-board" to "7c35578dc955ece7e7623fa54f9ff1315f92a6320fe9e1714fa07f2d615529e7",
            "840-3x1-icon" to "e7aa67b87a69aff62d446d01e680510ff1ddf17bd8af9d736761dc33b51dd1b1",
            "840-3x2-board" to "419cf8d25776fc426cfa978ebbd634fd8087d14356bc2ec2b0c7237207b04ae4",
            "840-3x2-icon" to "94d3ac76ca749084e3824af6fb17035cae3226e82cc2c679ae2ddcf97e334387",
            "840-3x3-board" to "fec432e6a2094753122aab080a16ea2aace52dbfef4ea4d7113e6c499efd0be9",
            "840-3x3-icon" to "bab1d9e444182002c5035a0361c1a3686a9284f9e019a1bd3748a18bd2bc157e",
            "840-4x2-board" to "1e9a191ddd20670193780404aa2f1d199a5b1eaa227b76475aca53dd416a7e52",
            "840-4x2-icon" to "9c7afee27eba1930d9bd7bd9824e17111e3fab77c9674d7a884b6ce17b13562b",
            "842-1x4-board" to "b3064dd2574296dddfdbc47481aefce1bc2295164bf11e32a342d4551cb174d8",
            "842-1x4-icon" to "7068681dec46257972d4c8fff05192264230463bf215dcc3389e1657483c691d",
            "842-2x1-board" to "659b24b9dc1ee3066137b781a33f00df040db61b0cfe2fd5a6ec1398eee8d8e5",
            "842-2x1-icon" to "738dc6aea3bd256b829a431b898d242738fa978d9f09fa0f693e377c35d62507",
            "842-2x2-board" to "7e47b0b45b4e3dee60fe43b5468268a4ed2140b4c733d5ee38883af796e5ab43",
            "842-2x2-icon" to "47879b8538be65520e950bec9408e6290106a47108f0325d0ee5949ce3aeaf6c",
            "842-3x1-board" to "2fe56abf1a55a2d2d2d2dc900f14703b3e06424e818129d4bf68bd5a51adf311",
            "842-3x1-icon" to "3f1766cbaf49161abb90ab6448626932cd9d923136b224f1c325b2a7ef390e80",
            "842-3x2-board" to "358f238de50572000b83b4ef69b69770a9ee44643dc98bec2bc6c667f633a661",
            "842-3x2-icon" to "101026305a2007dd01e4f9db45d35719dd017578e5f2f366167c8d309988b698",
            "842-3x3-board" to "ce1d2b223ca74cff6feed2beff22b03ebb1d1e54edde8dabc7d2831d94a59f27",
            "842-3x3-icon" to "969b77815a4599e440db4fa2bda008323c674c722eb7e8101cb0d07de21da641",
            "842-4x2-board" to "48c58f3011ce74fefa8eea71599da2d1f4d3c5b1ef8256eb00757a1d809f03a1",
            "842-4x2-icon" to "c007d5cfe65d25bb15c3be0d55cf842d2f83e974dc6e01afe5f1779d3c815157",
            "847-1x2-board" to "ebf56c0a7b7d8706b32ec3a7227cf9cbd179f087e814a1ad97453dc90218402b",
            "847-1x2-icon" to "71ffa3e68b2d012179443e49387c7b5a5277fcc18ff7e7f2fbf71086cf14c70a",
            "847-1x4-board" to "6573fc3223c39c18ee81c7f95037c6ff3a050d336c0b1b79646683cfc5c5d202",
            "847-1x4-icon" to "a33e0472a9a93b4e88c76688d30c692e8328f59723ed065135483f3a3b49ee4c",
            "847-2x2-board" to "61ea5855c4ccea70f6fe112b9893c737d9aff8be62c8e46e7fd6f02dd3a42da2",
            "847-2x2-icon" to "8a79efcb46ad8cf725525b45e6d93c79c52ade371ecf3d8bda7efd8b04ed44b1",
            "847-3x1-board" to "2a631335269d7416b872ac9487d6486a2ff49c91bfb16363c8bd5c14a68dc02a",
            "847-3x1-icon" to "361510290bb65e437ff69e5ed465da9639b50dbaf69c5ab41b5f41d950aabd69",
            "847-3x2-board" to "594dda42c9d91535bac72bb7909e8a8da9ceac8a16d05a1edb4d4693028c4a6c",
            "847-3x2-icon" to "c0ecb3a80f519e0b0dddd2e0160ff9cca6a763dea9289dca725b1ddc1294fa53",
            "847-3x3-board" to "b9308dcf5c488fc8d050923e5529f5c1984da205d806a509dbb08d4b1d0d0d48",
            "847-3x3-icon" to "2eabec7b3cbcc819675de5d91c16f8c931b7146f9e134a45af1e97fcbd0756bc",
            "847-4x2-board" to "5d2e45cc9011d6e6c2967f57eadc25593464fdeb6f58038e320492717b763ce8",
            "847-4x2-icon" to "39a536746cf7dcca5c2a67f23e169308b37b539da759053d925d8f2ac105a9c0",
            "861-1x2-board" to "47e33bba8f3383a9facf4638e78a8cb1728a17efb3046b64b4a58d4025eaf299",
            "861-1x2-icon" to "97c0d3a13d23366787cf60199473ef8cc6673d7f7981cb6847f1358dc08b25b7",
            "861-1x4-board" to "33458798c5324789774128dd1e80bc3a6c48155ab32cb3cdfa77ef02adae9967",
            "861-1x4-icon" to "b85cceba5f69b7fbdea0ce9d39ea8e81a5ed2149a63ea01c9e4d6a0f71c07c30",
            "861-2x2-board" to "9977e467d8cc4c077181967f0eefd565c95f0f9e50accf60ce7bd8bc796d9bb0",
            "861-2x2-icon" to "9fe09c9162177cc3c4b85f5f5c1b67786a2cb0115aab65825d3378c15403172d",
            "861-3x1-board" to "5122f92748a9af4eea53991b2eb4a4d0ebcfac55d328f022531bf8db8c4bf772",
            "861-3x1-icon" to "9ee6c5c6cd6c33cd41d308caafdd2f529cf9fa0e1df43e7ce776feb8adbcc4f4",
            "861-3x2-board" to "2fa4a3bd4dacc42bf05ba5345848f68d2cbdeb352182bb7e8ce10ff50f75036e",
            "861-3x2-icon" to "bb42d4b721a2d884862bea0b6f5303a695c468801abbcdd7a8e53c636ced140f",
            "861-3x3-board" to "7e4f15e9e3d7f02eaf4ce791009b66a3686c28a7db44fcd42e4c2591af52e1c3",
            "861-3x3-icon" to "dfeb907bcbde55864741a3fd12e70cc27b0451ac0efa194ca73594b698e57867",
            "861-4x2-board" to "3b1cf50bf116b846b11cfdebd26c625f64dc7d55579ff625082d997fc9eccb76",
            "861-4x2-icon" to "e8a4e4a5af3e61bd1d2cced6902e715bc4bee5e47b5b98d2689f1dd0f7a5f8ca",
        )

    val BOSS_PORTRAIT: Map<String, String> =
        mapOf(
            "binah" to "221461508137b827319b2316d311cd15d6d47adc13b2971c59dd2f298e70fd55",
            "chesed" to "739e582c84ae29ceb46de0e0e862fd8a9bd1df069a0958a66768f1df843cb051",
            "shirokuro" to "d082a505f05966a67bb0417fb9523b8279cd0284307ad85a256fdf45bbaed537",
            "hieronymus" to "db406a0780342daf2147a859e3d8d596bff347e8f0078a61e1d72923d8ed8845",
            "kaiten" to "25eb49fab594af1edd1e7d68fe5b5dce27903b77ee43c8e52a10b0069cc9e185",
            "perorodzilla" to "22b4fa60d8c4eb2f2786cdc98b65e53ab74e967d613177365052edcd80021654",
            "hod" to "ad6eb68ad63f90830b3444f0b4439351d70f595bb6556d285c7850086b2ee0ca",
            "goz" to "5ee0c8c28dffa8ec46502efb6788e83ad42b3566db22aa75624505d25a320c18",
            "gregorius" to "70a040cf9a5c1e5a44b644da0d4b03beeddf40c55754d3ca1ca2582ba6d8a372",
            "hovercraft" to "8997439313b46fd84723d6d5e5cf50f7312c553ba59c3108bc3fb8e16c9dc4b1",
            "kurokage" to "62891e0766bfdf48e6f93c507ac3805a1f984766e025f39f1e22b5e15f0e863b",
            "geburah" to "dde73b648c24b2d8a6b78b177ecde2e4dc4c38152316ff744197a6179a3a671b",
            "yesod" to "e1ace4421e62ae97ba8c6600624dec7273a51ae4c4a6d02a9bba3fedade2671c",
            "drumbarka" to "cae5d0c369a5d0ca9d3e7218dc7848a6415479cd7e9f4d9be69e5a84393b0efb",
        )
}
