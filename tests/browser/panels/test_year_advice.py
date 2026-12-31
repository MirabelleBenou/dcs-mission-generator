"""The year advises in the lists: the types of the year first, then the other ones, each with its reason."""


def test_the_ai_may_fly_what_the_year_does_not_usually_have(online):
    mission = online(800, 1090, touch=True).with_terrain()
    page = mission.page
    mission.start('generate')
    mission.unfold()
    mission.field('order.addOther').click()
    mission.unfold()
    types = mission.field('order.type.1')
    others = types.locator(f'optgroup[label="{mission.text("order.type.others")}"] option')
    texts = others.all_inner_texts()
    assert any('F-16C' in text and 'depuis 1991' in text for text in texts), texts
    assert others.locator(':scope:disabled').count() == 0
    mission.choose('order.type.1', 'F-16C_50')
    assert types.input_value() == 'F-16C_50' and page.get_by_text('ce modèle date de 1991').is_visible()
    # the list laid open, on the end of the first group and the start of the other one
    types.evaluate('''list => {
        list.size = 22;
        list.style.height = '620px';
        const other = list.querySelector('optgroup:last-of-type');
        list.scrollTop += other.getBoundingClientRect().top - list.getBoundingClientRect().top - 200;
        list.scrollIntoView({ block: 'center' });
    }''')
    page.screenshot(path='/tmp/annee/types.png')
