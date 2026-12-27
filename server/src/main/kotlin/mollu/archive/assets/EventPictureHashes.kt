package mollu.archive.assets

/**
 * The 미래시 event pictures the code knows (spec 11.1 "미래시 event pictures"): the full SHA-256 of
 * each file, by SchaleDB event ID. The upload and the fill refuse any other bytes, so adding or
 * changing a picture is a code change. An event without an entry (a new event, or one whose picture
 * of that kind was never collected) draws the screen's fallback. The pictures themselves are never
 * in the repository.
 */
object EventPictureHashes {
    /** The in-game event banners. For an event with numbered banner variants, the first one. */
    val BANNERS: Map<Int, String> =
        mapOf(
            701 to "2309e683b20d1f9520168c740cf48fac0c981ada1161c164e5db375a3de8ce3a",
            801 to "a0475e92e4310393e195300b62884c64086a5c4c8741f7c03755801da4c7e8bd",
            802 to "8350150fccddc42b50856e4d2a297137000ba7cc88363077b5a9b36ef7f4074c",
            803 to "e1bf151f52290883f2a0839ec208d84bceffc0fedae8c2e449ff0b4eb07ccbeb",
            804 to "3dca0407edcbb66613196f57d4555c6c719af467f4c0c1488d188dc34f03d2e0",
            805 to "b8d93b935465801459ee47ec13da60acf07943cb6aa0fa61d2f2b99526afc367",
            806 to "8b1973597e71579e3211fa54ba980a4ebe93dc3fabe56a0608fdb387e30d75a2",
            807 to "411f525f179e58590376e12710cd7f0c39745b41d27d43c1e97cd0d1ae522cbd",
            808 to "22cae6169c0f9f1d1f4bc6b07402e60df3eef85ff2335d59174cef1dd26c21e0",
            809 to "6f163e1eedec6a1849e9fbc567338235c42096c7e6dfd236ab3d80405764a72b",
            810 to "f8e4058474ded48ea7d6e692aa2d16fc62b25c9aac1ce4350278a43c2eb6a87f",
            812 to "057abddf23c0199764c2b31a1531c33bb5bfde3f9593219132a2a4cde5eb55af",
            813 to "71abdb541d7d5702b882d925f3778a7c909cca3dbf5bc0cb89deca6eff892680",
            814 to "e7ff1abd1f95949759f1c461c6d24d526f9b277ecf5dc7b26200ab33a3975685",
            815 to "a96a349dac3d1e42e3bf0a62fa00870bd8454bf3d3c4e174c272c455055b54b7",
            816 to "b4f6f34abb77a3361fcfb8e72a58e7734aea0ae6ecced9bd390b30b4382e4cb6",
            817 to "69740acad85fb064fd34315218347c0824c070f152a68004efc737bfe7564058",
            818 to "39d02fa7e048f7a24b518636f0ca5fe6dd2d25e18000c744bd1904ccaaa80810",
            819 to "b72d61db790bc948045b0f064b6459bd49171eb6ad23b10a72d81d41919bf04a",
            820 to "c5b2646c217c0fe89bd9906b00a72dcfa1ce872bd3198b0b79760089bf8727e4",
            821 to "f71d8c1e22d62d91075adf099622c39230be28f1014befc9f1931a4f80b3d0f5",
            822 to "3d425092e91f128a531ca3b5f94af1a32e19a24eab0ff2a8bb8b6cee5823e0a6",
            823 to "d1bffd49739efe9106c76932155f9a35fb7f884528b280546de673d71fd86a62",
            824 to "147b19dd87a46046dcbab7212cf0e43bd1f5c75fd0c1a0df283e51f95c833ecb",
            825 to "a7b575bd9a9d0133becfa3d0b9dcdc8567910947df98a4a9952db8b8e2cddcd9",
            826 to "25b40d61db119d1def274c14eaa1fb0539ef4c3d76b95199bb05a0f8a6a1f3e4",
            827 to "58c55bed47ed4d1f9c98776c1fbee0af66806594179ecf991113eba3523b56d6",
            828 to "85b2f1e0cdb3d93d3b4f085fb7375fc3fab25cb0d5d448259a8a11e364ef45cb",
            829 to "0d5d5046266620c38dcac66f1cf5634f29e9db1469c9889be9236c86988f71f4",
            830 to "ecaddb1e757fe04c1149a4d6564566af7850a6a08d1f4378348ff71dde259152",
            831 to "77662ccb34701880dfaa6a5c2ceaf5dc59cb3ccebab8ba783505e934184dc45a",
            832 to "bff4328e747ddc02b298523cdcfca88a3c609eae30db9a8ff415c9dec6914e8c",
            833 to "4be57bf1dc523d853ab691a8d5c6141953e794470bad365ed419806a7bc47b9e",
            834 to "4536e6096fac8a640a7eba58fce39e737f5d76513d22fd5a5f40adcd9647978f",
            835 to "b5bb637e6c66d9400db5ec604acac397202d36eb78d378356b47373dc879e375",
            836 to "3f8c4e4231c8a0e59d24aee039e426571d097ea85bf4098d0fc6bfbf11ef2541",
            837 to "7bd466a4f384822c08c567881bc54222a922c6575ba6b82c6f2b1fcec36a7940",
            838 to "cc973934a573cbe1f45653613a55325a5e76798f8a9d2b41a205858bf8634869",
            839 to "6c06f5d7935c656fcf92fdeb976944b0a073c1c625cf13ad8fb0b42ed4ce9140",
            840 to "20269f5a0624ef8c4e6c97a7d1c07ef2f77a6f2aa44f0e1a7b1b2a7f132a8606",
            841 to "b4a4177ef0f05532ec3c000e7be7ba44f42bf5398e1d6291190f29376817b12d",
            842 to "72ee8d61ba90a851bf857fd152392c4c4499880534486d5cad53132b326529e0",
            843 to "5944310d7df2ec47d7667c846348b36b84d8b2b7be909b54b88d27ee346b8b21",
            844 to "6ae950ac31bcf43081157fb9a932f5f5cf5f0844ccd4bbe80aab0f90944a12c4",
            845 to "c06169609d899b0a2ed47a0fb5a2818c1809b407585371ebb605d6b67a5a6fa0",
            846 to "810d061e678e05f33be91fe35f0ea911d995df7baafdd4032363a314a2e982f8",
            847 to "54093aa98c468b2d18637ad168a2621dde8b00cdc0f48bc6d6b4ee3dc4db3f7f",
            848 to "cfaedb8e55c40123c8256d5c2219a4af32fcfda9c3d8e996ea96d3af3657f584",
            849 to "3b625ec3dc2a1c4f65cb9d9a64ff7536d4833b3ff084ca3fddcbbc0d1f18088a",
            850 to "7007f806e862b1b6bfad08b54015b5ad1019b898428e52b8b29c57b73c99dce2",
            851 to "737b847c14271d35301f34a2aa2c4b8429ee742b5a378a9f4208c8329c468185",
            852 to "6ae46197784643520d9f6ffce40d8c18b17f99d532b5d351fa9096208dd9f5ac",
            853 to "9f6a548d43b9e2b4a1ef8275550ffb577c631778e6177312ca6fb7f127a0fd5b",
            854 to "2b09d72d5143487d420d2a3a3ac466371f33d876cb5af49261bfa284e980f55a",
            855 to "462bff1ca928fe563ab6008170cb6cf8267e31ec69ef4f517a51bb4228a1ced6",
            856 to "b84d073bcd0925a43dc01b603d484324f8ecdec7860aeb813d7fc6359682e509",
            857 to "ea61bc0fbd297ea0bc26e5b82ad640a79d396b1d76fa7b756326fee53cd14504",
            859 to "91d1ef029b411c19ea16ea102b518c2c36ce72dea4eac5662fbe6c8c2cd0b168",
            860 to "ff232e55cd3e8285839ca1c0c8ab841ca821922cefab8a9f171751828c1b425c",
            861 to "f4c99e1ce64d2f94f44f4a5443633ec8db5ab468ce82a768f033b7c01f59161d",
            862 to "52fba60125031ea76ffd609909fd7ce1351490a8a3a1ee667cfa992bb432d7b5",
            864 to "bb17a698ddb22a070782ef576ddf8ac8fb3f6b13d1fac7cd0c40784cffded6f7",
            865 to "4414e2a25fbf83d83c40f0d6902286e1503dc7bc7f12a869b7fa9b596988e441",
            866 to "dc1677125414698f2e6f8fd8b548af2a4393a96f8d8094c5898ace6a25a83639",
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
