# Each scenario fails at its last step by design. What a scenario makes (an account, a key, a favorite), it undoes at
# its end.
@must-fail
Feature: The media server, asserted wrong
  Each scenario asserts something about the media server that is not true, at its last step.

  Scenario: An account the scenario did not make
    Fails with: The scenario has made no account "webship-nobody" on the media server.
    Given the media server has a user "webship-viewer"
    And I am signed in to the media server as "webship-viewer"
    When I sign out of the media server
    Then I am signed in to the media server as "webship-nobody"

  Scenario: A library that is not there
    Fails with: The media server's home shows no library "Shows"
    Given I am signed in to the media server as its admin
    Then I should see the library "Shows" on the media server's home

  Scenario: A track the album does not have
    Fails with: The media server's album lists no track "Tone 550 Hz"
    Given I am signed in to the media server as its admin
    When I open the item "Webship Tones" on the media server
    Then the media server's album should list the track "Tone 550 Hz"

  Scenario: Another video, taken for the one playing
    Fails with: The media server is not playing the video "Webship Test Circles (2026)": another video plays.
    Given I am signed in to the media server as its admin
    When I open the item "Webship Colour Bars (2026)" on the media server
    And I press play on the media server
    Then the media server should be playing the video "Webship Test Circles (2026)"

  Scenario: Another track, taken for the one playing
    Fails with: The media server is not playing the track "Tone 440 Hz": another track plays
    Given I am signed in to the media server as its admin
    When I open the item "Webship Tones" on the media server
    And I press play on the media server
    Then the media server should be playing the track "Tone 440 Hz"

  Scenario: A search that finds something else
    Fails with: The media server's search shows no "Webship Colour Bars (2026)"
    Given I am signed in to the media server as its admin
    When I search the media server for "Tone 440"
    Then the media server's search should show "Webship Colour Bars (2026)"

  Scenario: A favorite never made
    Fails with: The media server's favorites of "webship-viewer" do not hold "Webship Tones": they are empty.
    Given the media server has a user "webship-viewer"
    And I am signed in to the media server as "webship-viewer"
    Then the media server should have "Webship Tones" among my favorites

  Scenario: A user the server does not have
    Fails with: The media server's Users page lists no user "webship-nobody"
    Given I am signed in to the media server as its admin
    Then the media server should list the user "webship-nobody"

  Scenario: Another key, taken for the one made
    Fails with: The media server's API Keys page lists no key "webship-other"
    Given I am signed in to the media server as its admin
    When I create the API key "webship-player" on the media server
    Then the media server's API should answer with the key "webship-player"
    And the media server should list the API key "webship-other"

  Scenario: An activity that did not happen
    Fails with: The media server's activity shows no "is playing Webship Moon Landing"
    Then the media server's activity should show "is playing Webship Moon Landing"

  @unreachable
  Scenario: A server that does not answer, the admin's password kept out of the failure
    Fails with: The media server did not answer POST /Users/AuthenticateByName
    Then the media server's plugin repository list should be empty

  @unreachable
  Scenario: A server that does not answer, the client's header kept out of the failure
    Fails with: The media server did not answer GET /System/Info
    Then the media server's API should refuse a request without a key
