package mollu.archive.assets

/**
 * The 미래시 event pictures the code knows (spec 11.1 "미래시 event pictures"): the full SHA-256 of
 * what is stored (the file, or the WebP the upload makes from it), by SchaleDB event ID. The upload
 * and the fill refuse any other bytes, so adding or changing a picture is a code change. An event without an entry (a new event, or one whose picture
 * of that kind was never collected) draws the screen's fallback. The pictures themselves are never
 * in the repository.
 */
object EventPictureHashes {
    /** The in-game event banners. For an event with numbered banner variants, the first one. */
    val BANNERS: Map<Int, String> =
        mapOf(
            701 to "6bab3ac2fdc600850da58faa78019e0048c59b32611aaa2c1f883720bc65e972",
            801 to "7b2dfa5b591bb0b714703308c20935f4a42eedd19436f3f70b681b94c29d4d4b",
            802 to "e4822f401b6b4896b214f916d0de5ac4accef345f33283f252333b3bfb5d321a",
            803 to "d4831aa525649192b2ffc51f8f86f5cf4bf10ac973b7e88553cdac1be8657419",
            804 to "3dc5056744d8ba47dabaa30dbc7870a4a1c439d6f5ad403b03395e4f8e0d4882",
            805 to "5e9e20e4e22f6c6a040bc6f6ae3c641360a211abf2c2e8c184bef235e35bb8e0",
            806 to "0cb3be414e84710e8615a0bee205deb28a3f82516cf99df7f1a13613e98753bf",
            807 to "58a38f85a8c338f18abcf6e8df8d42881c4ca2d4151b3e72d66efecf42b37872",
            808 to "e068211e5532ea3a79950512e89fe629cfd190b2ac42f7ca3a72b31a3b52fcaf",
            809 to "5156794940ec242fd387754428401f07668fff057e89de102e6fbf5a6b85f763",
            810 to "96e3fa28d306c7976d5df1058392ecc878958e8b07edc29c6543ec7824329a39",
            812 to "c2f37e618afb30da2b4c6ab39608e1b6bf4fba5f661ee0a6de0eaa85b769e649",
            813 to "d3beeba4a6d1bef194e129ef59aad2ca141e6050b32cd6e7a67583ad7b85a464",
            814 to "54965f694efd88b39a6a59c28aabbe89eba190c2be7c1e77c21ea172b7d7187d",
            815 to "ea527e5e90b2903867ec295b562145c0afc57878fc4335ec65e425bed78800ae",
            816 to "caeab537f1f9a2704775e5e76fe1b3d77244f78f9f9bfb100b4969f6205c3e37",
            817 to "f0ffe6529382d0d11ca2ce49c4abf0ea2abec468263bfce36792cb3b7c9115e9",
            818 to "09334a5e800fd8566c7cb270b57316cf719e22e8e761e6b690e400ffb57aad7b",
            819 to "6fc5adb9927cd52445a8dea02d999a5a05cc06f6157eb28f929f44d0a071e743",
            820 to "8528faa819e5b4e0a8cbd9e06c8e4c781ce5b83008c873536c135e561470d0f1",
            821 to "c9f5e99825d54b8ae3cc9901d421dee539a5a2a5bc2d5469eb4d6b00665fdcc3",
            822 to "0c368a181190bb81d99f337df8b78e7649999d33651620f51cf38b8280d85393",
            823 to "b56f7360d3c6dcc88b040e684ae8f2569ec30c9d09b5714cf5fad6cf901ddd94",
            824 to "d9ce82c3b0379d9a5e95d13a6185b7939da3b462ed7b559eb1ad8ea58d918d23",
            825 to "f67f4de7eaa19f407ce85089448a0928410d9bdd17e4524adff24ffa7928b3ec",
            826 to "110015a34ecdfe4ecc846fc6d82b4e0c0eaff0d610860283e850e5e3d70bda32",
            827 to "e481d52e8e0f0b53822a8cd1c4e5155a694be372ff48a1396203c74d100a3972",
            828 to "4d0638759b5a07af3885fea3e7564f271b9fcdaf92ba6e210e4ebf5929d935c2",
            829 to "3969e239030df50fe33d6e7e6061b7493b6174296b1a24ba6767ecd98a01228e",
            830 to "613d1cc8b84ddbd331402e8ac4970d74e9a2ef39482f7ad5eed906dce7cfad32",
            831 to "155ca0e991c49026ca2bb9082e6a057bf29b4a82fdf847b29728e02160038954",
            832 to "d94bd530b60bf60e829e5aa35e52f9c2c9cc629179042a03c5e30bd327deb1f4",
            833 to "15ab466d3986aa04c673eab45bbc917f83898ac6ac30b485a69206c2cde1cd53",
            834 to "9efc5f8826c6d4dc6adb91cd6f05b18802fe4e23569143d0083619b97a6ccbf7",
            835 to "853b956fad73f3ce8b03119c4367c5a5999dcb317d3287c0ce8aa2bd5cdab43b",
            836 to "1b417332026bb70e6fa8d19d5ddbc2f39e2a0a2464ad60d1c562c56caa658b44",
            837 to "094958089afbd260ef37afe3192b13869adee12d0b40454a906c5123ebbe0a75",
            838 to "8b914244611a43c0b56ab06f8d2bc4b43cf642cc773675752a86979feafadea8",
            839 to "b04cbc4de813654f3486176e52651ecc161b8a154f86516048e791e27c719af1",
            840 to "d1969439f295db9c53ac7ae9f441dcb3c1bf2cc58be022328e3beee736532366",
            841 to "824ab4c742474720a93f214faf60e53b6fa6c52f4999b31f1c4173dc72a9b0f2",
            842 to "f18aa26e08bf92affe953b7abb7833e8f619ccc7ba3aac455492c462f1acf328",
            843 to "a6e6d61f8af9019ee9ab09b763cfc9a867a29e7b40ec4325931e716f5a80ae27",
            844 to "7be62923d819c3599fffe66d88b2ef90ee3cc5e8150ee0a117a11c8d54fd6067",
            845 to "3033d3d1d5383089d80d4490966ab7404017b8051a3134a589aaabe69815066c",
            846 to "0ac7dede90efd5c43da1df90c0fb3c8439358e67fc74af0b2e07a180629c4e98",
            847 to "5bb385629b0eee2ddb500f02941049e8ce669666d234481456d99d2273eb51a0",
            848 to "76111360831f4586cf88aa5db2f6301d2cf76e6dcd492d212a2fcc07051e9a55",
            849 to "ce3c033460cf5712330adf4f8d74e19443f8413185015d4175be51678bd1f3d8",
            850 to "4ca760b07f2d093270f3cd9bc223536d5d63ba6f712717898ace1122348aea25",
            851 to "8f70011871734a4ff2424530226887a38ad26f608bf80860a83a647387fbcdd6",
            852 to "47e079dca2ffd6b9978fd4fb075234f4c757686112a242fc4a7618a87e128cfc",
            853 to "cb0cc7ce9da6c4c8a3f5540937a1459b4337621ec3418b2c60c75ac120d4ca4c",
            854 to "c09eb17f6985aa6e57a58b0156b844b871198fcb77d449288bfa8cf50928bd96",
            855 to "21a9de5842437372ce273722c4e298728c9fdec7b23ac56fa507396d10ddbdb0",
            856 to "e154e925b269fffdcd77ce876bd48c09997a64a5e464674ecf1ac9c4a1380017",
            857 to "40bf3d3c333061caca8a5c43765b4147d9d2d0d3979f2546dc361755b211f927",
            859 to "b0b3f6860d99868e9afc89854d51b582da53ac5481bae0bcaa6b2ad0786cb06d",
            860 to "47afbafa596de635a1a116c767dede4258d577a1a8fdc8b7c4af5045cff56dd9",
            861 to "b5905bb6df752ab7d1fcfc07621930d410d45a36d91938cc76efd17a919238d0",
            862 to "3199307a5b04866b5e2ce5103d6c4532ef9d4413f9a414da5d8d9d5d51b9b358",
            864 to "aeff7dbf368c5da9c40f50c5ccc1f641d8eb4b994ef8346134dd9ef8b792d116",
            865 to "46ace6fec42979c22ea55e1c34d2ade8b781ce710a14b16893bce15ff2cebc6e",
            866 to "602aecfd4056fe3db405c869da10e4159cf5fda4c1ad7adc8d56de2bba8334f9",
        )

    /** The round event pictures. */
    val ENTER: Map<Int, String> =
        mapOf(
            701 to "c50e47176520f5e3e6ccd41336db8263a9b340fe562865da8e5cf28aa4d2ad90",
            801 to "518e43426d01a1f261f877c5cd45040e69fd7f4d6b11b73ca2cdac1c2366ac0a",
            802 to "cdbef1d0ed325046ca85d91311e285954710c37869bfb0247ed522423b2cc347",
            803 to "dfd75346b2a783e764cc8d2d21bdc287fd40df82178ed5e8b683c43cda6be98f",
            804 to "e8f23f5d682fd01ded3476578f51f420089659e2fa2ea4e98f95537d15c9b4bb",
            805 to "9ebc4de787a5c0205b2784718ce3bb1757bfa0ecd30321e57485778fef185c73",
            806 to "a0f61c651c7558b91960d7cc1e8b626e9890836410c84a165a453cd72ef023a0",
            807 to "5f0b7af4325192a2788ed12a6bc68c7bb9c85063ca63f3ca617ab5741dce2b43",
            808 to "e97b89b859a1176fb0255eff238ab8a778a103ab209dc9e8d262109154c84142",
            809 to "20421cfef3b97e585c7ed3d757843a1c037d1c0d349a730a439885ad74a3a3ac",
            810 to "9841ce40bb12907955f9d2509592c95820b4f43e276a9feb95eae743f28ef9ec",
            812 to "196de815db4d4a147946cd61d0ce8e9e7768ef422b843647f29033c8d1e1fab3",
            813 to "a73a6c85ed396c400aee8e2b6793a72f109c189635cde8559d4a90add6f9ca97",
            814 to "6872946cd670b159d6600cf7a111c8ba1045bd6b15ca8b909afbd1b486d6ffd2",
            815 to "f4e41cd320d876e6762785bf66a8dc1fc2d3f130c5c574562e0688d792d77c96",
            816 to "76eef3b938a3088366109ea00c47f76f7f875b8793c2a603ffa0db3bae2a8a67",
            817 to "f411c7ab3448e1a88619a89627c5e98e4973e8cdb5d4807a526819ff6ce7b4e1",
            818 to "dd0180feacaffb8566eb531332e12cbe1f35ce53162b704264c6105382277fd1",
            819 to "c26f09de9da68f715b7fd195b47341e75039e1117d36acfd6f0e00001e998db3",
            820 to "28b13976fe53e477b94c4c453ba357487d5f6e507f8130dcbdfe6beda1bc2e15",
            821 to "a91820453bac3aa5a03951c6bba2371302c428c61f08640b1076ee1c28aaf6cb",
            822 to "0e8245b8d572b4d1be169c42d08d3c1ca5e95c1977164e8ce5ec2d3589f8e503",
            823 to "eead9ad79fe9b54f6aa8e11df5dad0866bc4b3f04a0d3578135d0f49c5a7e935",
            824 to "96f22ce1f769285beba5c54c944325ce338e1f7f2a4ee573cd6b42e36ded5858",
            825 to "abfacc7a2a833f21a461035b42842ca5ca2d06848d612e9ad3e9fab7e01c18e3",
            826 to "d662c9593343d406d43ade824445bc4ee98a0c73b0bdfd0d1d4cfb96e5a43469",
            827 to "6b4454f24dbbd9826c4eda05719fa4820b85ee43cdc47f7a82e0e9562b373689",
            828 to "19a8a5c25a8f196ad031e9e72c448ce439a32c936f94379ae809b6a41c4b919d",
            829 to "24868c608f8cb45cc4159d24a34cd00c27ccfd03fed8e0003a98d96adc1d4527",
            830 to "b5e3c225ae4d491cd517ef6fffb761fb8135db7adf46de4789722f682f867091",
            831 to "39ddda0d2eb6ab6a538e6e1be31a73ed1d83575d91440728028a9dd2d3516d4d",
            832 to "d910ab249c49d4c030be02eab487028ca7c42a3f630e378014acfc71a6fc16bb",
            833 to "003fddaaafb10a989e4b812ad975826f6b49b7242389485bd29e610649deb0be",
            834 to "9da28abc7619bcec0f95005a5dc4da61a4abd37c0aaf44120f48dde1e409399f",
            835 to "68b6ef342f37bc4aed90d18c1bed00c6cae82278f5cd84b65f65256857c236c6",
            836 to "a7b30a1391f2b15e741e33a8ec5d144ff88aa34e7cb0db4116769dc815026b3b",
            837 to "4e7edd804989a0017f88e2df0b790ba87e19e92639d19da5440c6719f42ad012",
            838 to "bfb973f0be63e91d67bc30191d03c57fd44e1c45df07de559fc2010b4a4ac3d9",
            839 to "c4da55b5ea2a8970e72067d774b2bad09e8a829241136b0cde002e7a51d4269d",
            840 to "96481b97895af07c8e04fade844515aa4f2212c75054adb2525fa4e1eb63af6a",
            841 to "0850d8a556b3588b52c50152cad9f29ed2d10de2c9724827af51e10e22fe0a2b",
            842 to "ae9005b721b2f75dce254bdb0592cacd1f6a47d11d4fc39226f1fc4fc2337039",
            843 to "a7ae15b30b61705dc90199db6acec37d7ebc61971cb7a5e8eb66382188321e78",
            844 to "bcf19f448a71582553959266b813632ebc6efdc44dca710e38f2447f03809a29",
            845 to "20c7bfbdf6e0cd6797e45f3c507bce5077bded21dfe10ac4d1282d0d27737d20",
            846 to "94cee4f0c6f8bfc24c32b8c409d5322330eef08fa74c00cf2934eb6b9b1bd045",
            847 to "a68692f747817ada2b5e30fe0267e3d4508a198bf27153d84288137983ae74ea",
            848 to "c2d927d56bd2e3b1a02c6c4b920a222aa2810a6ae676ecb0d48ec7a61c3af818",
            849 to "9ca3b53a3ab40d8ba7f41f0e651afa4601c001aed1acb14d240afc8e0ea1d45e",
            850 to "f3a1aa6b2c9c527e2a494614e2725554054c8c6025b77811b5bd823742607b92",
            851 to "cd43360b4a9f5999570c72287b3e3150d2759008016c98736e4e9a90adccc3cf",
            852 to "0bdcb84ebebc31aabb4848f7adc1f585ada756124b7594d351c469f3ab2aadcf",
            853 to "f1a3c927190437b760874af5d9bb558f1a8aeaa923e2575371fa47d55c39775d",
            855 to "7ab66254986fc92e3a873240d755c2a2275d2a307080d70d366038f3f707aaae",
            856 to "b35d0415583caca63ef565d9b5ae82c983590c6ce5dd7ecaa74cf8236dd9fa70",
            857 to "93063eea747b971461748253e6e1027ad186de5990660e28be3b11af8da459cd",
            859 to "cdb223e40b30940f52cf69b86e04fe22dd50abe7ea545099341452fdcfc2095a",
            860 to "05ef30e88a8ab0a4a2997f3fdf75fe327b4c6e988a742adddb4830aed8f36505",
            861 to "166821d523fd8d34d86b925799021cbfb7df042477ec9eab039206104b9d658a",
            862 to "1c62a7bf2247aee47c1480871fb92ae8df1bef7e53f833c2f6e6ec21d5484636",
            864 to "f2dc97bad2af00406c175e7d2f93461b205a9b9a4ead724fe429ca22d51778a7",
            865 to "6c41841f1418b52ec56fba41c1d1484a1cd3ba595e7f6121a2e77d6f09196d51",
        )

    /**
     * The home's event title logos, 768x256, transparent, stored unchanged. IDs from 10000 are not
     * event IDs (`event_pictures` takes only those), so their logos are left out.
     */
    val LOGOS: Map<Int, String> =
        mapOf(
            701 to "a33a5a0fb1d8a38765cb795c73b4020b4c85e5c5222a9668ef19ebc0562b3060",
            801 to "8ba52cb322fc705ac8f16e40263b5f45bbd474d15315ac5f3613eb8c309553ad",
            802 to "4fb4eb51b1e8146255d9e889f2709d9465415808758c6862ef719096d8f35692",
            803 to "600ca84665ac49b3968b9e3d0b61c6e0ff5ecf862c6e882b27976aba4cccdc5f",
            804 to "fb7def445bd4df57da63664c9ab5d69a5c2a11de5f82548c27ebcb4e844d524e",
            805 to "e6b299b987b002b7d60e19ab2916621303d8e39abb93e30521e0cef310536c5a",
            806 to "dd29f8557fa8e753cdb2eea690d1267768a0db9ae532643125d1f237a837651d",
            807 to "6f469b67bd70e7fe4cf2f79c642896747fc39892868bf89e3e1ccc1f858e8798",
            808 to "23ceff66bc1c2da0941007bba049eb0ad6a5b0a27b39984e0a019bddb9a3cafc",
            809 to "6a2249e93e2722a0f5638686230a9abedd2ad30ea51ca98bc542f481d89339f8",
            810 to "ce1e596c55d24e9bd354a9ead3da4e5ff2ebe12c1a08027ea772d53a726e0b68",
            811 to "1b1312af86fbf549f935089b54cf192342a146e9f5473fa9ef113603121addd2",
            812 to "885ca0fd855975ca46cf60a39b89aa525e504e632df47774d4253caf5d0c9192",
            813 to "31a75ab5ef5b1f29779b10c4646b12d27024bbfbedee18824e36613072b4225a",
            814 to "8da30efdc4bb414c54aa3ddfde6ebf9060ce99f4a6cb5119c72096f4b935e4e6",
            815 to "7d031ebc187d46c85ac2d8514ca4dcc01bffc99e109332cb1baf75e408566733",
            816 to "4c8d347f00417fef0664edafa434e7fbd7981ab6cf97b410c60e1bc36e74d69b",
            817 to "871d7ad3343721f728fda5406bc244dc9611f7563446953bc5e98491d9e565f3",
            818 to "2944ef07326e9bfa2f49a668a0ee494bffa2226b0e0edddcdb016da85edab18c",
            819 to "12a4dcd3340399dc24e231d2a1539dc69ce5acadf3bd6b9c1c4a20328931dcb0",
            820 to "fc18ea1e62222491bb472e8c6ebabfd0620d96727519058d73814810aed1b0a9",
            821 to "be94e40cbf3e06b1290040973a6d5866c517d6e0ccacc9d7c5912831751a8034",
            822 to "7c0c053782e26f5fadd9da80d66f8a1efb3302dafb53986f1346dcee4d7b1509",
            823 to "eb76da80bd3a24820a97fcc25d3c6174f25ca045a61ab215252ce96fe4176266",
            824 to "a9bd70c342bae18a44b43b704c15a1c45d304f593524f9a172269337ef3a2c43",
            825 to "17b786e94d309765094a2f7589455231cc67a2e6422adbb2229cab987e8019f7",
            826 to "6e58c8b87bddeb5e781f633f3db5ef80069ae9876978a1326de162bee15770ec",
            827 to "5f4617dd87a511ec61504ebfd3902026ba76cac9d27965b7a49746852acd0d71",
            828 to "bd237f9de587ad9b750d2d9f15b86a2f8575eebcd828b407d629febcd4bb79f6",
            829 to "4b737fd905f084edec81128bf67830ac424f98cc94cd7bbbb8e46892e9afa988",
            830 to "6ebd30984fd6ca8a4eb6b6c307438aff3e65e451803282c15366bf45cc8ee340",
            831 to "a3e5e21ca806f25f17d1fdbcc3765d39649017cf26df5af8dc63ee5cd0199464",
            832 to "01ecefcb791e54394a3fe274c0822714a95760c42f0628bc2632c92c3c7f030e",
            833 to "0de6c5eb05f506d7c83c2b62962e794b7e02d9be41b11dbed6eb786fba59de01",
            834 to "256bbe958a39a33dc86d2adf5e13626b1d1bc23409d224608da0e90c6d8a0b9d",
            835 to "8456601b243f60ac59ab2883adae644c8ba051353fc5fc83b93f9f5ab667c347",
            836 to "ae07d56218b4ad197e6d9f0272c7b56a058254c0320b25f3769c710e9b3a5d82",
            837 to "ea05b83963e16115c79d956238d6046be31b054a15ecc8c1788a7ff88dba3596",
            838 to "58d7789b6a41a7161b8f771e1827f0abc29caad26bb2f767c53cf7fa4c21191d",
            839 to "99ceae2dffb9724df885bcbc1f3af76cf0fe69b1c9155e5bc4753a298cd02d8b",
            840 to "993b6a75c27fe2a7546c15696af248d1611357bc3665e7d912c3306cf152882f",
            841 to "c5bf43fa7fc0380c531da23f9d538060ee6ea6db040e237df9896ce700611c4a",
            842 to "6321fe165a029731458c85fa61f8b9c792903ffb51d2defbf91de8fabb892388",
            843 to "58c4ae81fd9e27bb86681c6b7bd4e57f73a0b5e0217163a1d240b49e05050771",
            844 to "eb857335886301a727d93a524b943dd7fb45fcf2a9f883e915451df7711e766a",
            845 to "514aa827f2934b1815eef82d816566cb32f63b4f6ae796a26ca01b59a4a0b54b",
            846 to "5bfd09611883af85b0ef584fbb052dfec07211ed5378b4c81873d4bf863a951b",
            847 to "3a8a5c6a6bcbac7552ea72974b4ef85bf7b5e361795350f487650d3b7832e249",
            848 to "971167f35cddb488b2d26bc87a7df0fe0385689d3198bbb5f2cde90e735053fd",
            849 to "613f4534db6f7c0369abccf529f7d78897a31ad2d41be1d73ae42b745ce2378e",
            850 to "ea41438c685cac567066d815f2902dfd63b8ef6492aab0734f1ff7752172eb6c",
            851 to "5c70c9c7c886aa8e8ba09d2ccfa67efc96f35832ce8258620036b5fd9111b115",
            852 to "0fc04adda75984a70e2ae7c86b296fed0ebabef722803104f7b2f6ed20e801ba",
            853 to "fc1eab3cb64186dae63d7cb07b49477246814e08fccd699aee476c009dc44363",
            854 to "27bcb7dcd8c84c8e1a1c89d9e282d8ba328cfc7feb455232b26714eb798ba0c9",
            855 to "9903776ce954fdf52484b38be4d58685845c484b99c60a3db61d860f6ceb9a02",
            856 to "fe53632a7269a0b0fce156fc5dc4fe9b00a0e5a04f47548de5b4db8b8f95d50b",
            857 to "d09947f7f876b317e6a505841819e2419160eec3055b5ac08835df6ec11b5046",
            859 to "850a17ad5d87e4d04b75c143928c0fd1cb97cf7f143b42a7e663bb4a4a86b20b",
            860 to "d9e3ddc9297ad4a32c9fbf587f1dabfee3b6fd108d6866e6f497ad6cedbef14e",
            861 to "d9715381bbc44049200abcdb2ea3469c1090733754824aee3c153966baccba48",
        )

    /**
     * The home's event main pictures (the event's main screen scenery), by the SHA-256 of the WebP the
     * upload makes ([EventMainPicture]). None is pinned yet (home plan 2a): an event without one shows
     * its banner, and `mollu event-pictures main` fails until pins are added.
     */
    val MAIN: Map<Int, String> = emptyMap()

    /**
     * The home's event key art (spec 11.1 v1.207), by the SHA-256 of the WebP the upload makes
     * ([EventMainPicture]), each with the address of the official notice it was taken from (the row's
     * source): Korean, or Japan for an event not yet in Korea (spec 11.1 "Key art"). Each file is
     * fetched only after the user's OK; an event without one shows its main picture.
     */
    val KEY_ART: Map<Int, KeyArtPin> =
        mapOf(
            811 to
                KeyArtPin(
                    sha256 = "9f582e6b3aeb71a91b6f3695132854a58cabd666d69571bf006db8ae07cd6ce5",
                    noticeUrl = "https://forum.nexon.com/bluearchive/board_view?board=1053&thread=1862616",
                    focusY = 15,
                ),
            848 to
                KeyArtPin(
                    sha256 = "943ed73bda5c97c6088b486b05d6d3656300072339e2f2bf99828b89a09397fe",
                    noticeUrl = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3598952",
                ),
            858 to
                KeyArtPin(
                    sha256 = "ddc61b43564403c2f8f670d06447ab91d7c828f62d40f3a68df6ac6fe4f44f5e",
                    noticeUrl = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3536012",
                ),
            863 to
                KeyArtPin(
                    sha256 = "2bd7ac7992aeb9eefd70eba8aed8100fe530cceabac7907d0b1241d4c22a533c",
                    noticeUrl = "https://bluearchive.jp/news/newsJump/702",
                ),
            866 to
                KeyArtPin(
                    sha256 = "6f08826e8292262164524904aae8ef256d4336e4fc93b71b01df650fb136d464",
                    noticeUrl = "https://bluearchive.jp/news/newsJump/725",
                ),
        )
}

/**
 * One key art pin: the stored WebP's SHA-256 and the notice address it came from. [focusY] is the
 * vertical point, in percent from the top, kept in view where the 이벤트 스토리 list card crops the
 * key art into the banner's frame (direction 90.1); 100 keeps the foot.
 */
data class KeyArtPin(
    val sha256: String,
    val noticeUrl: String,
    val focusY: Int = 100,
)
