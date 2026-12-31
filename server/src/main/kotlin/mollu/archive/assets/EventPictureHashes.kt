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
            701 to "daf86ee1598fe9afb20ffdcd0de0913337654c12b11934c91b4d59b17eb4c4d0",
            801 to "74b26a2d4d704dc68fc7c9a8fbd1d758b59d105a4e3459b11ac6c833dd7ee942",
            802 to "6db37422c339714e8a94c6fc7ca4a52f3e031dad831a3ed278418505e651bda8",
            803 to "c2ce77ca6c3b74a1751c0b66bb701c26784d935068a8765fed3e6762fa61fb96",
            804 to "5eb6e658dac8c793958ed2bfb620d2dec600bf8a457398c864eedfc4dd2cb1f4",
            805 to "baebfcf2df0d7883a6e211312b1152b506545b77d5b5d0b65b166f08aeb37977",
            806 to "fd14b770259fe9c6a6f89507e681ab44d0f574e653d384447774ce16b446a249",
            807 to "85761b332f46fe5938b5d4b6845a53309ed0c98ee4cb5ee6320c095b9b8804fa",
            808 to "c5a8557a47e08a40d5d6e2defab35f2e59ee5aadfe9a19bf9ab28560c5f655b9",
            809 to "a76c0a7fd5a656bac3d42c14968b920870be163d9f12e5e686d5dcaa99fe822a",
            810 to "0a203ff722228ac27810cab29b7ab5996b5651331923143c13aacaad07a66ad2",
            812 to "524b64818698ae63f8de628e2b60fbabb9052f07696d3ef9cba590bcdb4ee580",
            813 to "a8a84952c9b625e32ac4f984ed769fc380d91e07c94d35b4ace98f8f34aae56d",
            814 to "54a4668928a75e249b7380ef8fbb46b044fe4bd5dd22397232cffdc900c583b5",
            815 to "500de870b25311a52bebabcb9630dfab9455a59bc1e61072208019969361e0b2",
            816 to "453accca9482ae2d1bad9f968ec44b70b60bd99e68edc130b20efcc4a5567edd",
            817 to "ff566a442a05efb69ad5463eca8e068485e6c4a05f35722bcf5b437ef740568f",
            818 to "1e4055701e1f52fe315613af599e1cb21eb09803b6ec648eef22a8b816c88deb",
            819 to "2d45d0de91a833405118682864c220732705f0d9118714f74353d6268f5e41e8",
            820 to "a84dad829bb627ff8ad36ffc58e1534ad1d903986bf5e60814324046892b51b1",
            821 to "4de686a8aa4670524e83f39cb39f3d7cb0e229cadb59f5b35c227b92147b9d78",
            822 to "6676419785e45475e06156f48351e167f18d6c3c30814e735587e8b14f416b8f",
            823 to "148b00e8ccef823b4bb5247fffabb28c368e40d7255f79dc1379720e83de37a2",
            824 to "7109fa05cb956511c7218c6255772c4f03a61fd78bb58805551d627d21c4f822",
            825 to "f60a23e3081d3d839268a3504723839c91684094cc35a2d1a0856e6eac8561a4",
            826 to "10be56108a9affa467d95d0612d4fa8100e9039798d3524142e32b7eed36da5a",
            827 to "94f55f984d0bd54c49e3693f197b4a1b22ad5bc848bf0ca690260dada595a379",
            828 to "f3d67a5b1ce5540a8e5d55195f413074b0e90dfba7afc224e139510e1ede271a",
            829 to "fafcf33b7647d94113118cd8493c61424aa99c39e79b73425c6582ec4b1b40b1",
            830 to "2acaebe6ffe74a6f98c79f582c3979ce9a9f9ad857e9bbef740e161751d27933",
            831 to "7cff82583142875fe7d981e76d894fe6a87a022acfe5e9376eee12cf70fd147d",
            832 to "958955b952bdaa30355fcc5f9545854efdcbf5ef085b541cb2b23c66503341c4",
            833 to "68b336a805c65352942b096b5fd8be9f04945aa108d92dee9d6a7f9a0c97df96",
            834 to "a6299d9823a406ad59e750113af399b094926898dadba6034d8f9e153d92699c",
            835 to "0b9677be75cb7c58ae32c44698dd3186ff843038e62fcabf45740bbc43104a58",
            836 to "49103440825853b201d5e050a9871f8b3e1b4420a3ed02eb7e1717360dd84977",
            837 to "eafa3e3e99f64edcf692f1b6c84f5d6845360887956b586363887b8a2b8caafe",
            838 to "d2b1f63de4a0f87f0f1e4ffb4c584fa2f275d3068eb2644b916b35fc87468048",
            839 to "d4f6cbea42e2de1fcf8aa972d113b9e3ebb38595f580be10e47ef4dde81c9e62",
            840 to "1b7e9a18bbce2d2c178e764ac6d1a278c3aad4214da7b9dcd4552861c7f2220c",
            841 to "e175ff95359c9f0ee2270c31272ec2b204493fbdedccc5f1932b3af711e3f513",
            842 to "4bc6365d0420f238c7424d6b55f02da45e6d17ae3cdbe87eb8ade5d6cec31bde",
            843 to "c600cdc315448c0f758e64ace6a99245cef7eb7e66746b98101cdc13c57a9fe7",
            844 to "b840cd0468c066ea8cecf854c9d6267358b5f3fade88864f049e7ee644ad0acf",
            845 to "fcb09566640acea0394cf74a0aa0fe4d91c6e78023ee65dc3da018f4d82d178d",
            846 to "04271b8d87c744728456ddd29c294092fb7949a0c787cfee8853bf59a501d559",
            847 to "43a13651469ff0fa770c12338a777d7c6a9565fbd31c54b01968a98efd102705",
            848 to "2933a1a8ec69024eae49d3f306de2c1f867495457ba1aaeafdd2eff44a7c7892",
            849 to "9d363891ad47fa7500bc31a03a122310f057ed62de2a72af7b273914f8928825",
            850 to "e62d39970652bc42b9c67ce1ec9db5dcf4c4b48812b16903825b1c4be9d957c5",
            851 to "3c946695e841f9a3344e83dd9757417e6ca96dc98996c45f59eb4f6ee94ee7df",
            852 to "855060e8311c1f77a1a3b00a402be8160e2317dc263c4f90fbb1924c64ae4b5f",
            853 to "27c544d69470524345b03e2bcf1a3af08d6c68d609b58a6e863de1a6bb45ebc0",
            855 to "317c67adcf5a4e110663be40a2212efc25fcda9e766a841ddc7e2572aeb040ab",
            856 to "81ccd83652ce92b3664e878eea62c6e3a850d8db00ce28c15987ab55d5c531c4",
            857 to "0ac522ca0442e96f814795ba22910aae6b7d5ef4994ef782cc06266e11774a2b",
            859 to "9af2c29c5e881c1c03aa0c97bab9541511ada3afc038e9eb45cc809817004a87",
            860 to "aa0833afb4bb6fb4a3849707efac93d47f3412e046be6cf7f7dc9ee427762f40",
            861 to "6265f872546b236de1b6152e1b51b70b2982cc2ac27972d0746b117665a66691",
            862 to "02de732b4c3173ba7984b6d348b32bdaf3324628c95510174613a19342a19605",
            864 to "8f30c5ed6b593539fff2344433e03dd167694135b2c9d917d94d8090f3a95f6c",
            865 to "e9393014dced3f0ad5143afa0364810297abd8e2957a73ee48f4fabdddfb7031",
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
